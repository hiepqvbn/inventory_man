# Connect Inventory to VibeHub

VibeHub v0.2 can save private shortcuts to already running Inventory instances in **My Apps**. The local Docker experiment prepares a package for the draft VibeHub App Specification. Docker starts and operates the containers in this experiment. See the [container deployment guide](CONTAINER_DEPLOYMENT.md) and the [compatibility report](VIBEHUB_COMPATIBILITY_REPORT.md).

## Add the test instances on the Mac

1. Start both Inventory instances with Docker Compose. Open <http://localhost:18787> and <http://localhost:18788> on the Mac to confirm they are reachable.
2. Open your existing VibeHub at <http://127.0.0.1:5175> if it uses the default development port. Sign in, open **My Apps**, and choose **Add App**.
3. Enter **Inventory Test A** as the app name and `http://localhost:18787` as the app URL. Save it. Repeat with **Inventory Test B** and `http://localhost:18788`. The catalog entry is optional.
4. Choose **Open** on each card to open that Inventory instance in its own tab.

Use `127.0.0.1` for VibeHub and `localhost` for these Inventory URLs to give them distinct browser hostnames. VibeHub requires distinct hostnames on launch because browser cookies can be shared across ports on the same hostname. The Inventory links work on the Mac running the containers. On another device, `localhost` refers to that device.

VibeHub protects the My Apps shortcuts through its own account system. The browser opens Inventory directly. Inventory has no application sign-in, so its data is available to anyone who can reach the container's HTTP endpoint. The test stack is intended for this Mac's loopback interface.

## Package contract

- [`vibehub.yaml`](../vibehub.yaml) uses draft spec `0.1` and the application version from `frontend/package.json`. It references a local build recipe and contains no executable installation steps. The `local.hiepqvbn.inventory` ID gives this experiment an owner namespace pending any future registry assignment.
- The package provides one HTTP origin on internal port `8787`, including `GET /api/health`. The endpoint returns HTTP `200` after a successful read against SQLite and HTTP `503` if that check fails after startup. A startup failure can prevent the listener from opening.
- Assign each instance a separate persistent mount at `/data`. Mount ownership must allow UID and GID `10001` to read and write there. Both instances can use the same image. The manifest's configuration entries are optional because the image supplies suitable defaults.
- The draft's `standalone` authentication mode describes the external app relationship. Inventory itself has no login, so a managed runtime needs to enforce access at its gateway. The network entries describe policy for a future managed runtime. The local Compose stack provides two separate networks and binds ingress to loopback.
- Build, health, backup, and replacement are provided by this repository and Docker. Package review, manifest ingestion, provisioning, authenticated ingress, and managed upgrades belong to a future VibeHub runtime.
