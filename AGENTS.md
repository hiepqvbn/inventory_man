# Inventory

- Use the React and TypeScript app in `frontend/src/`. Vite builds into `frontend/dist/`. FastAPI serves that build and `/api/` on the same production origin.
- Keep backend HTTP routes, validation schemas, business logic, and SQLAlchemy models distinct. Use the shared session and database configuration for new backend features.
- Keep the database outside the checkout. Preserve unknown prices as null and explicit zero as a known price. Compute current totals without sold, donated, or discarded items.
- Use isolated SQLite files for tests. Run `.venv/bin/python -m pytest` and `npm --prefix frontend run build` before completing a change.
- Preserve the four-field quick-add flow, a single primary purpose per item, and iPhone safe-area spacing. Keep API responses out of service worker caches.
- Bind the app to loopback. Publish private access through Tailscale Serve. Leave runtime files, secrets, and existing host services outside project changes.
