from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles

from .csv_routes import router as csv_router
from .database import database_path as default_database_path, open_database
from .media_routes import router as media_router
from .routes import router

DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"


def create_app(database_path: Path | None = None) -> FastAPI:
    path = Path(database_path).expanduser().resolve() if database_path is not None else default_database_path()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        engine, sessions = open_database(path)
        app.state.database_path = path
        app.state.sessions = sessions
        try:
            yield
        finally:
            engine.dispose()

    app = FastAPI(title="Inventory", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.include_router(router)
    app.include_router(csv_router)
    app.include_router(media_router)

    @app.middleware("http")
    async def cache_headers(request: Request, call_next):
        response = await call_next(request)
        url_path = request.url.path
        if url_path == "/api" or url_path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif url_path.startswith("/assets/") and response.status_code in {200, 304}:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response

    if (DIST / "index.html").exists():
        app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
    return app


app = create_app()
