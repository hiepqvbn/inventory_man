import os
from collections.abc import Iterator
from pathlib import Path

from fastapi import Request
from sqlalchemy import URL, create_engine, event, inspect
from sqlalchemy.orm import Session, sessionmaker

from .models import Base, Category
from .schemas import LEGACY_STATUSES

DEFAULT_CATEGORIES = (
    "Computing", "Mobile & tablets", "Photography", "Gaming", "Audio & video",
    "Robotics & DIY", "Home & kitchen", "Furniture", "Vehicle", "Sports & outdoors", "Other",
)


def database_path() -> Path:
    override = os.environ.get("INVENTORY_DB_PATH")
    if override:
        return Path(override).expanduser().resolve()

    configured_directory = os.environ.get("INVENTORY_DATA_DIR")
    if configured_directory:
        directory = Path(configured_directory).expanduser()
    else:
        directory = Path.home() / "Library" / "Application Support" / "Inventory"
    return (directory / "inventory.sqlite3").resolve()


def open_database(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    engine = create_engine(URL.create("sqlite+pysqlite", database=str(path)), connect_args={"timeout": 10})

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")

    with engine.connect() as connection:
        connection.exec_driver_sql("PRAGMA journal_mode=WAL")
        connection.exec_driver_sql("BEGIN IMMEDIATE")
        needs_categories = not inspect(connection).has_table("categories")
        Base.metadata.create_all(connection)
        added_columns = {
            "items": {
                "part_number": "VARCHAR", "purchase_month": "INTEGER",
                "purchase_day": "INTEGER", "purchase_url": "VARCHAR",
                "actual_selling_price": "INTEGER", "estimated_repair_cost": "INTEGER",
                "sold_year": "INTEGER", "sold_month": "INTEGER", "sold_day": "INTEGER",
            },
            "wishlist": {"product_url": "VARCHAR"},
            "tags": {"pinned": "BOOLEAN NOT NULL DEFAULT 0"},
        }
        for table, columns in added_columns.items():
            existing = {column["name"] for column in inspect(connection).get_columns(table)}
            for name, column_type in columns.items():
                if name not in existing:
                    connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {name} {column_type}")
        # Rewrite only the legacy values, preserving when each item was last edited.
        connection.exec_driver_sql(
            "UPDATE items SET status = ? WHERE status = ?",
            [(status.value, previous) for previous, status in LEGACY_STATUSES.items()],
        )
        if needs_categories:
            connection.execute(
                Category.__table__.insert(),
                [{"name": name, "position": index} for index, name in enumerate(DEFAULT_CATEGORIES)],
            )
        connection.commit()
    return engine, sessionmaker(engine, expire_on_commit=False)


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.sessions() as session:
        yield session


def begin_write(session: Session) -> None:
    session.connection().exec_driver_sql("BEGIN IMMEDIATE")
