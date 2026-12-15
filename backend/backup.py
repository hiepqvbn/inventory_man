import argparse
import os
import sqlite3
from contextlib import closing
from pathlib import Path

from .database import database_path


def create_backup(source_path: str | Path, destination_path: str | Path) -> Path:
    source = Path(source_path).expanduser().resolve()
    destination = Path(destination_path).expanduser()
    if not source.is_file():
        raise FileNotFoundError(f"Database does not exist: {source}")

    descriptor = os.open(destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(descriptor)
    try:
        with (
            closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as source_db,
            closing(sqlite3.connect(destination)) as destination_db,
        ):
            source_db.backup(destination_db)
            result = destination_db.execute("PRAGMA integrity_check").fetchone()
            if result != ("ok",):
                raise RuntimeError("The backup did not pass SQLite's integrity check.")
    except BaseException:
        destination.unlink(missing_ok=True)
        raise
    return destination


def main() -> None:
    parser = argparse.ArgumentParser(description="Create an online Inventory SQLite backup.")
    parser.add_argument("destination", type=Path, help="A new file for the backup.")
    options = parser.parse_args()
    try:
        print(create_backup(database_path(), options.destination))
    except (OSError, sqlite3.Error, RuntimeError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
