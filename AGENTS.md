# Inventory

- Use the React and TypeScript app in `frontend/src/`. Vite builds into `frontend/dist/`. FastAPI serves that build and `/api/` on the same production origin.
- Keep backend HTTP routes, validation schemas, business logic, and SQLAlchemy models distinct. Use the shared session and database configuration for new backend features.
- Keep the database outside the checkout. Preserve unknown prices as null and explicit zero as a known price. Compute current totals without sold, donated, or discarded items.
- Use isolated SQLite files for tests. Run `.venv/bin/python -m pytest` and `npm --prefix frontend run build` before completing a change.
- Preserve the four-field quick-add flow, a single primary purpose per item, and iPhone safe-area spacing. Keep API responses out of service worker caches.
- Start production through `start.sh` with `INVENTORY_HOST` defaulting to `0.0.0.0` for LAN access and `INVENTORY_PORT` defaulting to `8787`. LAN access on this Mac mini is `http://192.168.0.6:8787`.
- Run production as the single per-user `local.inventory.server` LaunchAgent with startup at login and automatic restart. Use `scripts/install-launch-agent.sh` to install it and `launchctl kickstart -k "gui/$(id -u)/local.inventory.server"` after backend deployments. Keep the binding defaults and avoid launching a separate Uvicorn process.
- Preserve the existing private Tailscale Serve target at `http://127.0.0.1:8787`. Verify localhost, LAN, and Tailscale access after deployment. Avoid Tailscale Funnel and router port forwarding. Keep runtime files and secrets outside Git.
