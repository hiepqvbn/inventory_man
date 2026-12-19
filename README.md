# Inventory

A personal inventory and wishlist for a Mac mini and iPhone. FastAPI serves the React app and API on one origin. SQLite stores the data locally.

## Setup

Use Python 3.11 or newer and Node.js 22.12 or newer. On this Mac, Homebrew Python is available as `python3.12`.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
./scripts/install-launch-agent.sh
```

Inventory is available on the Mac at [http://127.0.0.1:8787](http://127.0.0.1:8787) and on the LAN at [http://192.168.0.6:8787](http://192.168.0.6:8787). The launcher uses `INVENTORY_HOST=0.0.0.0` and `INVENTORY_PORT=8787` by default. The installer records any host, port, and database overrides supplied in its environment. Keep the default port for the existing Tailscale route.

The default database is `~/Library/Application Support/Inventory/inventory.sqlite3`. Set `INVENTORY_DB_PATH` to an absolute file path to use another database. The initial database contains the default categories and zero inventory and wishlist records.

## Private iPhone access

The Mac mini preview is [https://hieps-mac-mini.encke-delta.ts.net:8443/](https://hieps-mac-mini.encke-delta.ts.net:8443/).

On the Mac, check `tailscale serve status` and confirm the proposed port is available. With HTTPS certificates enabled for your tailnet, run the following command and open the printed HTTPS URL on the iPhone while connected to Tailscale. Access is governed by your tailnet's access rules, so use a tailnet or rules that limit access to your own devices. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

```sh
tailscale serve --bg --https=8443 http://127.0.0.1:8787
```

In Safari, tap **Share → Add to Home Screen**, enable **Open as Web App**, and tap **Add**. [Apple's iPhone guide](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26)

Stop the HTTPS proxy with `tailscale serve --https=8443 off`. Use the LAN address on the trusted local network and keep Tailscale Serve private. [Tailscale Serve command reference](https://tailscale.com/docs/reference/tailscale-cli/serve)

## Service and deployments

The `local.inventory.server` LaunchAgent in `~/Library/LaunchAgents` starts Inventory at login and restarts it when the process exits. Use launchd as the sole production process manager. Logs are in `~/Library/Application Support/Inventory/launchd.log`. [Apple’s LaunchAgent guide](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)

```sh
launchctl print "gui/$(id -u)/local.inventory.server"
launchctl kickstart -k "gui/$(id -u)/local.inventory.server"
```

Build frontend changes with `npm --prefix frontend run build`. After updating backend code, use the launchd restart above and verify the localhost, LAN, and Tailscale endpoints. To update the installation path or environment overrides, rerun `./scripts/install-launch-agent.sh`.

For maintenance, stop the job with `launchctl bootout "gui/$(id -u)/local.inventory.server"`. Start it again with `launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/local.inventory.server.plist"`.

## Development and tests

Run the API and Vite in separate terminals. Vite proxies `/api` to the development API. Its local URL is [http://127.0.0.1:5173](http://127.0.0.1:5173).

```sh
INVENTORY_DB_PATH="$HOME/Library/Application Support/Inventory/dev.sqlite3" \
  .venv/bin/python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8789
```

```sh
INVENTORY_DEV_BACKEND=http://127.0.0.1:8789 npm --prefix frontend run dev
```

```sh
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pytest
npm --prefix frontend run build
```

The tests create isolated SQLite databases. Use the built frontend to test the service worker.

## Item details

Add from a filtered Inventory list to reuse its category and purpose. Open **Optional details** for a part or model number and reusable tags. Inventory search includes part numbers. Open **Spending details** on Home for purchase cost by tag. A tagged item contributes its price once to each of its tags.

Under **Optional details**, **Purchase date** accepts a year, a year and month, or an exact date. Use the calendar or **Today** to pick an exact date, or clear the field when the date is unknown. Inventory keeps the precision you entered. Home shows net spending across purchase history alongside the current ownership count. Monthly purchases, category spending, and recent purchases include Sold, Donated, and Discarded items. Monthly and recent views use recorded purchase months, while category and yearly spending also include known costs with partial or missing dates. Category percentages use the sum of all known purchase costs. The wishlist shortcut counts Waiting and Approved items and sums their recorded estimates.

The status picker offers Keep, Underused, To sell, Sold, Needs repair, and Donated / discarded. The combined filter includes earlier records saved as either Donated or Discarded. Sold and donated or discarded items remain in purchase history.

Choose a status under **Optional details** to enter the relevant figures. **Sold** uses the actual selling price and an optional sold date. **To sell** uses the existing resale estimate as the expected selling price. **Needs repair** has an optional estimate and uses Notes for the description.

Net spending subtracts recorded sale proceeds from historical purchase prices. Missing prices are flagged. An explicit ¥0 selling price is a known amount. Expected selling prices and repair estimates stay outside net spending.

Open **Cost per month** to compare the lowest costs among items you own. It divides the purchase price by time owned, with a minimum of one month. Known free items show ¥0. A month or year entry estimates age at its midpoint and shows ≈. A year-only purchase from this year needs a month or exact date to calculate the monthly cost.

Add an optional **Purchase link** on Inventory or **Product link** on Wishlist. A wishlist item carries its link over when you convert it.

Open a saved item to choose or take a cover photo or attach a PDF or image under **Tech docs**. Uploads can be up to 20 MB per file. Photos are resized and stored with the documents in SQLite, so the SQLite backup includes them.

## Tags

In Inventory, tap a tag to filter and tap it again to remove it. Each result must have every selected tag. Tag counts show all owned items for that tag. The filtered summary uses owned results that match the active filters and lists any missing prices alongside the known total.

Pin tags in **Settings → Tag management** to keep them near the top of Inventory. Up to six tags appear first, with pinned tags prioritized. **All tags** opens search for the full list. Use Tag management to rename, merge, or delete tags. Merging transfers item assignments to the destination tag. Deleting a tag removes its assignments and keeps the inventory items.

Find or create optional tags under **Optional details** while adding or editing an item.

## CSV import and export

Save the sheet as a UTF-8 CSV and open **Settings → Preview CSV import**. Use these headings.

```csv
Item,Category,Purpose,Paid (JPY),Purchase year,Condition,Est. resale (JPY),Notes,Use frequency,Next action
```

The importer maps **Next action** to status and accepts the older labels Use more, Repair, and Sell. Leave unknown prices blank and use `0` only for a known zero price. A value such as `"¥12,500"` is accepted. Review the row-by-row preview, explicitly select any suspected duplicates you intend to import, then confirm the import. Valid imported rows are added to the database. The inventory export includes Sold, Donated, and Discarded records. Export adds optional **Part number**, **Tags**, **Purchase month**, **Purchase day**, **Purchase link**, **Actual selling price (JPY)**, **Estimated repair cost (JPY)**, **Sold year**, **Sold month**, and **Sold day** columns. In an import file, tags can be a JSON array or separated by semicolons. The original headings still work. Download a SQLite backup for a full copy that also includes wishlist records and category settings.

## Backup and restore

Use **Settings → Download SQLite backup** to download a consistent database snapshot while the app is running. From the project directory, the command-line equivalent is shown below. Use a new destination file each time.

```sh
.venv/bin/python -m backend.backup "$HOME/Downloads/inventory-$(date +%F-%H%M%S).sqlite3"
```

To restore a snapshot, stop the LaunchAgent using the maintenance command above, then set `backup` to the downloaded file. Run the integrity check and continue only when it prints `ok`. Use your configured `INVENTORY_DB_PATH` if you override the default.

```sh
backup="$HOME/Downloads/inventory-YYYYMMDD-HHMMSS.sqlite3"
sqlite3 -readonly "$backup" 'PRAGMA integrity_check;'
```

Move the old database and any SQLite sidecar files into a dated folder before copying the backup into place. Keep that folder until you verify the restored inventory and wishlist.

```sh
(
  set -eu
  umask 077
  db="${INVENTORY_DB_PATH:-$HOME/Library/Application Support/Inventory/inventory.sqlite3}"
  test -f "$backup"
  recovery="$(dirname "$db")/before-restore-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$(dirname "$db")"
  mkdir "$recovery"
  for old in "$db" "$db-wal" "$db-shm" "$db-journal"; do
    if [ -e "$old" ]; then mv "$old" "$recovery/"; fi
  done
  cp "$backup" "$db"
  chmod 600 "$db"
)
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/local.inventory.server.plist"
```
