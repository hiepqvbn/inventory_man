# Inventory container deployment

Docker builds an **image** from the source code. A **container** is a running copy of that image. A named **volume** holds the database after the container is stopped or replaced. Give each Inventory instance its own volume.

## Run the two local test instances

Start Docker Desktop if needed. From the Inventory checkout, check that Compose is available and that the test ports are free. `lsof` produces no output when neither port has a listener. If it lists a listener, identify it before starting the stack.

```sh
docker compose version
lsof -nP -iTCP:18787 -iTCP:18788 -sTCP:LISTEN
```

Build the image once and start both containers with it.

```sh
docker compose -f compose.vibehub-test.yaml build
docker compose -f compose.vibehub-test.yaml up -d --no-build --wait
```

| Instance | Open on the Mac | Named volume |
| --- | --- | --- |
| A | <http://127.0.0.1:18787> | `inventory-vibehub-test_data-a` |
| B | <http://127.0.0.1:18788> | `inventory-vibehub-test_data-b` |

Both use port `8787` inside their containers. The published ports bind to loopback on the Mac. Each fresh volume starts with the standard categories and zero items and wishlist entries. Starting the stack again reuses its volumes. Use fictional records and attachments in this experiment.

```sh
# Check readiness and container status
curl --fail http://127.0.0.1:18787/api/health
curl --fail http://127.0.0.1:18788/api/health
docker compose -f compose.vibehub-test.yaml ps

# Follow logs and exit with Ctrl+C
docker compose -f compose.vibehub-test.yaml logs -f --tail 50

# Stop, then start the existing containers again
docker compose -f compose.vibehub-test.yaml stop
docker compose -f compose.vibehub-test.yaml up -d --no-build --wait

# Restart the running containers
docker compose -f compose.vibehub-test.yaml restart

# Rebuild and replace containers while keeping their volumes
docker compose -f compose.vibehub-test.yaml build
docker compose -f compose.vibehub-test.yaml up -d --no-build --force-recreate --wait

# Remove the stopped or running containers and test networks, keeping volumes
docker compose -f compose.vibehub-test.yaml down
```

### Erase the test data

This separate command deletes **both test databases and their attachments**. Use the exact Compose file and project name and run this only when you intend to reset both test instances.

```sh
docker compose -f compose.vibehub-test.yaml down --volumes
```

## Runtime settings and storage

| Setting | Container default | Purpose |
| --- | --- | --- |
| `INVENTORY_HOST` | `0.0.0.0` | Bind address inside the container. The published host address is configured separately. |
| `INVENTORY_PORT` | `8787` | Internal HTTP port for the frontend, API, and health check. Match it in the container port mapping. |
| `INVENTORY_DATA_DIR` | `/data` | Absolute directory for the default `inventory.sqlite3` file. Mount a separate writable named volume here. |
| `INVENTORY_DB_PATH` | Unset | Optional absolute SQLite file path. It takes precedence over `INVENTORY_DATA_DIR`. Keep it on the persistent volume. |

The image starts as UID and GID `10001`. A fresh Docker named volume mounted at `/data` inherits the image's directory ownership. For a custom mount path or a bind mount, provision a directory writable by that account. Apply host UID mapping appropriate to your Docker setup. The sample [environment file](../.env.example) contains example values for a direct `docker run --env-file .env.example`. The two-instance Compose file starts from the image defaults and sets its storage and published ports explicitly.

Inventory stores records, settings such as categories and tags, photos, and document attachments in SQLite. The database and its WAL and shared-memory files live in the same directory. Theme preference is stored in the browser for each origin. Downloads such as CSV exports and backups go to the browser. Production builds serve the site at the origin root and use relative `/api` URLs.

macOS standalone setup continues through `start.sh` and the `local.inventory.server` LaunchAgent, with the existing default database and port. The existing LaunchAgent installer accepts `INVENTORY_DB_PATH` for a custom standalone database. Use the [standalone README](../README.md) for that workflow.

## Back up and restore

Download a consistent SQLite backup from **Settings** in the specific running instance. The backup includes photos and attachments. Keep it in a private location outside the volume and outside the checkout. For example, back up test instance A from the Mac terminal.

```sh
backup_dir=$(mktemp -d "$HOME/Downloads/inventory-vibehub-backup.XXXXXX")
curl --fail --silent --show-error \
  http://127.0.0.1:18787/api/backup \
  --output "$backup_dir/inventory.sqlite3"
```

Restore into a fresh volume first. Set `backup_file` to the verified backup from the instance you intend to restore. Choose a new volume name if the example name already exists. The backup command checks SQLite integrity and refuses to overwrite an existing database.

```sh
backup_file="$backup_dir/inventory.sqlite3"
docker volume create inventory-vibehub-restored-a
docker run --rm -i --network none \
  --mount type=volume,source=inventory-vibehub-restored-a,target=/data \
  inventory-vibehub-test:local sh -ec '
    umask 077
    restore_source=$(mktemp)
    cat > "$restore_source"
    INVENTORY_DB_PATH="$restore_source" python -m backend.backup /data/inventory.sqlite3
  ' < "$backup_file"
```

Check that `lsof -nP -iTCP:18789 -sTCP:LISTEN` shows no listener. Open the restored copy at <http://127.0.0.1:18789> and verify the records and attachments. Ctrl+C stops the copy and keeps the restored volume.

```sh
docker run --rm \
  --publish 127.0.0.1:18789:8787 \
  --mount type=volume,source=inventory-vibehub-restored-a,target=/data \
  inventory-vibehub-test:local
```

## Upgrade and roll back

1. Back up each instance separately. Verify a restore from the backup and retain the previous image under a local tag.
2. Build the candidate image. Test it on a restored copy before replacing the containers that use the original volumes.
3. Recreate the containers with the same instance-specific volumes. Startup initializes fresh databases and applies Inventory's existing SQLite migrations to existing ones. A startup migration can change the schema before the health check reports ready.
4. Verify health, a known item, and a known attachment for each instance. If an upgrade fails after a migration, use the previous image with that instance's verified pre-upgrade backup restored to a fresh volume.

The frontend uses the npm lockfile. Python dependencies follow the version ranges in `requirements.txt`, and base image tags can receive updates. Retain the tested image for rollback if you need the exact same build later.

Anyone who can reach an Inventory instance can read, change, or export its contents. Keep this experiment on loopback. Managed hosting would need an authenticated gateway that covers the entire app origin and keeps the backend reachable only through that gateway.
