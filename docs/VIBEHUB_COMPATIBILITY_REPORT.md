# Inventory VibeHub compatibility report

**Experiment v0.3 · Inventory 1.2.0 · draft VibeHub App Specification 0.1**

Inventory meets the draft **Level 2 (Packageable)** requirements for local ARM64 use. The manifest points to a working build recipe, and the same image runs as two independently stored instances. Level 1 connection instructions use VibeHub v0.2's existing My Apps workflow. Level 3 awaits a VibeHub managed runtime and its access control.

## Assessment and verification

The existing application is a React and TypeScript frontend built by Vite, served with the FastAPI API on a single origin. The browser uses relative `/api` URLs. SQLAlchemy runs SQLite initialization and compatibility migrations at startup. SQLite contains inventory, wishlist, categories, tags, cover photos, and attachments. Browser theme settings are origin-specific. The default standalone database is under the current user's macOS Library directory, and `start.sh` starts one Uvicorn worker under launchd. Docker packages the same backend and production frontend.

| Check | Result |
| --- | --- |
| Draft manifest | YAML parsed successfully. The declared spec, app version, build files, health path, port, storage links, and configuration agree with the local proposal and recipe. The working identifier is `local.hiepqvbn.inventory`. VibeHub v0.2 has no manifest validator or package review workflow. |
| ARM64 build | Built natively as `linux/arm64` with Docker Desktop and Compose on the Apple Silicon Mac. Docker reports a 73.1 MB image, running as UID and GID `10001`. The frontend uses the npm lockfile. AMD64 remains untested. |
| Build inputs | A separate BuildKit check with synthetic files confirmed that database files, unrelated photos, environment files, Git metadata, development caches, and logs were excluded. |
| Startup and health | Both instances used the same image, reported healthy, and returned HTTP `200` on `/api/health`. The automated suite also verified a generic HTTP `503` when the necessary SQLite table was unavailable. |
| Binding and isolation | Both containers used separate named volumes and networks. Docker published `127.0.0.1:18787` and `127.0.0.1:18788`. Connections to both ports via the Mac's LAN address failed. Both databases began with zero inventory and wishlist records. |
| Browser and media | Chromium loaded both production frontends. Quick add saved a different fictional item on each instance, and accessing the other item's ID returned `404`. PNG and HEIC cover uploads rendered as JPEG, and both PDF attachments downloaded intact. |
| Persistence | Chromium confirmed each item and its uploaded content after restarting the same containers and after replacing them with new containers on the same volumes. |
| Backup, restore, and overrides | SQLite backup downloads worked in both browsers. A backup from A restored its item, cover photo, and PDF in a fresh volume and passed health verification with a different internal port. A separate container initialized SQLite in an overridden data directory. |
| Existing standalone service | The same launchd-managed process served the same production frontend on localhost, the LAN, and private Tailscale. The host build wrote to a temporary output directory. All fixture writes used the isolated test volumes or temporary test databases. |
| Existing automated tests | All 48 pytest tests passed, including migrations against isolated legacy SQLite fixtures. The TypeScript and Vite production build passed. |
| My Apps and upgrades | The launch steps follow VibeHub's local My Apps documentation and source, and both `localhost` Inventory destinations worked in Chromium. Saving shortcuts in the user's VibeHub account, upgrades between different image versions, and VibeHub-managed upgrades remain unverified. |

The manifest omits a repository URL because the checkout has no configured remote, a license because the project declares none, and resource settings because runtime CPU and memory were unmeasured. The app version comes from the existing frontend package version. Native image builds use the Docker engine's target architecture, so AMD64 can be evaluated separately. See the [manifest](../vibehub.yaml) and [Dockerfile](../Dockerfile).

## Runtime requirements

- Start one container per instance and route its entire origin to internal port `8787`. Check `GET /api/health` for readiness after startup and migrations. Static assets, `/api` calls, media, and downloads use the same origin at the URL root.
- Allocate a private volume at `/data` for each instance and make it writable by UID and GID `10001`. Preserve the volume across replacement. `INVENTORY_DATA_DIR` and `INVENTORY_DB_PATH` control database placement, and `INVENTORY_HOST` and `INVENTORY_PORT` control the listener. The image provides all required values by default and needs no VibeHub credentials. The app has no application-environment or instance-name setting. My Apps can supply display names for shortcuts.
- Treat the manifest's `instance_gateway` ingress and denied runtime egress as proposed managed policies. Inventory has no runtime outbound service dependency. Image builds fetch dependencies and base images. Inventory has no per-user login, so any client that reaches its origin can read, change, or export the data. The gateway must authorize every request, including API, media, and backup traffic, and keep the backend off bypass routes.
- Install reviewed image artifacts through a scoped runtime worker. Let the worker provision storage and run, inspect, stop, and replace exact instances. Retain the pre-upgrade backup and previous image and support restoring to a fresh volume. Keep build inputs, image layers, and per-instance data separate.

See the [deployment guide](CONTAINER_DEPLOYMENT.md) for initialization, backup, restore, and upgrade procedures.

## Specification and creator prompt feedback

The draft's basic recipe is small enough for an existing single-origin app. Its example covers the necessary HTTP and storage fields. The cost for creators is uncertainty about which fields are required and what values or operational guarantees they imply. The creator prompt also asks for public source, license, and resource estimates without saying when to omit unavailable information.

1. Publish a versioned schema and a validator with actionable errors. Define required fields, path and ID rules, accepted architecture names, and what each lifecycle capability promises. Keep source links, licenses, resource measurements, and higher-level capabilities optional for local packages.
2. Specify the public HTTP base-path assumption, how the gateway authorizes an origin, and a machine-readable way to say that an app has no login. The draft's `standalone` example leaves the last point ambiguous. Record runtime and build network policies separately.
3. Define mount ownership, health timeouts and startup grace for migrations, and how an app specifies its backup and restore workflow. Keep single-instance, restart, and replacement checks separate from cross-version migration and rollback checks.
4. Give creators a dry run that validates the manifest, reviews the build context, and exercises one image with two temporary volumes and loopback ports. Have the prompt ask the creator to identify live data locations and application authentication first, and have it report test results and declared architectures from observed evidence.

## Creator effort

The experiment changed **12 files**. It added eight files for the manifest, Docker build and ignore rules, Compose test stack, environment example, and three guides and reports. Four existing files changed for application path resolution, health behavior, focused tests, and tracking the environment example.

- **Reusable work** includes the multi-stage build pattern, a non-root runtime, a restrictive build context, same-image Compose services, dedicated named volumes, lifecycle and backup documentation, and a verification checklist.
- **Inventory-specific work** includes finding the single SQLite persistence boundary, preserving the Mac database path and launcher, selecting a meaningful readiness query, mapping the app's API and build output, and testing the upload formats with fictional data.
- **Automation** can scaffold the manifest and Compose file, ask Docker for native platform evidence, check which files enter the build, and compare named volumes, endpoints, and data across container replacement. The creator still needs to confirm storage paths, authentication, build dependencies, and how to verify a migration and recovery for the app.
- **Standalone behavior** continues through the existing login startup and crash recovery under launchd, along with the established LAN and private Tailscale routes. The application keeps the same frontend, quick-add flow, inventory and wishlist logic, media, and database backup behavior.

Assessment references from the sibling VibeHub checkout include `docs/VIBEHUB_APP_SPEC.md`, `docs/CREATOR_INTEGRATION_PROMPT.md`, `docs/ARCHITECTURE.md`, and `docs/MY_APPS.md`. Connection steps are in the [integration guide](VIBEHUB_INTEGRATION.md).
