import sqlite3
from contextlib import closing

import pytest

from backend.backup import create_backup


def test_backup_includes_committed_wal_changes_and_preserves_existing_file(tmp_path):
    source = tmp_path / "inventory.sqlite3"
    destination = tmp_path / "backup.sqlite3"
    with closing(sqlite3.connect(source)) as database:
        database.execute("PRAGMA journal_mode=WAL")
        database.execute("CREATE TABLE items (name TEXT NOT NULL)")
        database.execute("INSERT INTO items VALUES ('Desk lamp')")
        database.commit()
        assert (tmp_path / "inventory.sqlite3-wal").is_file()
        assert create_backup(source, destination) == destination

        database.execute("INSERT INTO items VALUES ('Camera')")
        database.commit()
        with pytest.raises(FileExistsError):
            create_backup(source, destination)

    with closing(sqlite3.connect(destination)) as snapshot:
        assert snapshot.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert snapshot.execute("SELECT name FROM items").fetchall() == [("Desk lamp",)]


def test_backup_does_not_create_a_snapshot_for_a_missing_database(tmp_path):
    destination = tmp_path / "backup.sqlite3"
    with pytest.raises(FileNotFoundError):
        create_backup(tmp_path / "missing.sqlite3", destination)
    assert not destination.exists()
