# Flood Dispatch Prototype

For the thesis pilot, use the PostgreSQL-backed backend mode rather than presentation data. The recommended free demo deployment serves the frontend and Express API from one Render HTTPS origin and connects to an external Neon PostgreSQL database over TLS. See [the deployment-readiness guide](../docs/deployment-readiness.md) before configuring a public launch.

## Hosted application

The repository includes a Render Blueprint and Dockerfile. Create a Neon Free PostgreSQL project, then connect the GitHub repository in Render and create a Blueprint from `render.yaml`. Set `DATABASE_URL` in Render to Neon's direct connection string and retain `PGSSLMODE=require`; never put the connection string in the frontend or commit it. The container builds the frontend with a root URL and serves it from Express, so the browser uses same-origin `/api` endpoints and secure staff cookies. On startup, it restores the empty schema if needed and applies migrations 001–010.

Render's Free web service does not provide a service Shell. After the first successful deploy, run `npm --prefix backend run db:bootstrap-super-admin:remote` from a trusted local terminal with `DATABASE_URL` and `PGSSLMODE=require` set to create the first Super Administrator. Keep the connection string private and enter the admin password only at the interactive prompt. Then sign in and add individual staff accounts. The hosted database starts with schema only; it has no road network, rescue units, or incident records.

The service uses a generated `onrender.com` address and does not require buying a domain. The Free app may sleep after inactivity, and Neon Free scales the database to zero after inactivity; the first request can be delayed. Neon Free also has storage, compute, and data-transfer limits and no production uptime guarantee. This pairing is for a thesis demo or small controlled pilot, not emergency operations or long-term collection of sensitive data. Check current [Render free-service limits](https://render.com/docs/free) and [Neon pricing](https://neon.com/pricing). GitHub Pages remains static-only and is not wired to the database in this deployment. Never put database credentials, staff passwords, or other secrets in frontend `VITE_*` variables.

## Presentation Mode

The presentation run uses local sample data and browser-side route/assignment calculations. It does not require the Express backend, PostgreSQL, or Python optimizer.

1. Open a terminal in `frontend`.
2. Run `npm install` if dependencies have not been installed on this computer.
3. Run `npm run present`.
4. Open the URL printed by Vite. The default is `http://127.0.0.1:5173/Thesis/`.

Presentation mode is explicitly configured in `.env.presentation` with `VITE_DEMO_MODE=true`. If port 5173 is occupied, Vite will print the alternate port it selected.

## Demo Accounts

All demo accounts use password `demo123`.

- Mara Cruz: Coordinator
- Rico Santos: Field Responder / Dispatcher
- Sofia Reyes: Dispatcher for Rescue Unit 1
- Miguel Dela Cruz: Dispatcher for Rescue Unit 3
- Ana Bautista: Dispatcher for Rescue Unit 4
- Lia Mendoza: Administrator

Every dispatcher profile is paired with one rescue unit (Rico Santos is paired with Rescue Unit 2). Coordinators must generate and confirm a recommendation before a dispatch is created. Each dispatcher sees and updates only their paired unit's active routes.

## Suggested Walkthrough

1. Sign in as Mara Cruz and show the incident overview, road passability, unit status/type, and notifications.
2. Open **Dispatches**, choose **Re-optimize plan**, review the feasible assignments and routes, then confirm only if appropriate.
3. Show road statuses and the pending/verified report workflow; presentation-mode road data is simulated.
4. Sign in as Rico Santos to show the assigned route and route-status controls.
5. Sign in as Lia Mendoza to show local demo account management and system activity.
6. Use **Reset sample** from the overview to restore the initial sample records between walkthroughs.

For the cleanest repeatable walkthrough, reset the sample before starting, use the Coordinator profile for steps 1–3, and use the Field Responder profile for step 4. Recommendation previews are local simulations; they do not call the Python optimizer in presentation mode.

## Prototype Limitations

- Demo accounts, roles, notifications, and sample records are stored in this browser and are not secure authentication or persistent shared data. Dispatcher-to-unit pairings are part of this local prototype and are not stored as production user or unit assignments by the backend.
- Route optimization requires a positive `distance_km` per edge. Database mode uses imported distances and endpoint-validated per-edge `geometry_geojson`; missing values are reported without straight-line fallbacks.
- The demo is focused exclusively on Bulihan, Malolos. Its approximate sample graph is scoped to the pink Main Road category shown in `Bulihan Standard Map.pdf`; blue subdivision roads and green detours are not included. The PDF supplies the category reference only: node positions and connectivity are placeholders, while edge distances and passability are simulated. Nothing in this graph is surveyed or suitable for real dispatch. The map notes unrecorded and potentially unreachable areas in western Bulihan. Replace this sample with verified road-node and edge data before operational use.
- A pending incident remains unassigned until a coordinator explicitly confirms a recommendation. Incidents without a feasible passable route remain listed for follow-up.
- Coordinator overview and dispatch map selectors include pending incidents so their pins remain viewable before assignment. Pending incidents without a unit show the location only; use the assignment recommendation/re-optimization action to evaluate them after road or unit availability changes.
- Demo recommendations and route previews use only the approximate Main Road graph. A disconnected incident stays unassigned; the demo does not route around missing graph links using other streets.
- For supported demo endpoint pairs, demo-only route fixtures provide a recommended route, a distinct longer alternative, and a blocked route. The recommended and alternative fixtures are tied to sample road-edge passability, so marking a mapped edge impassable promotes the longer available route and re-optimizes active dispatch distances; restoring the edge restores the original shortest route. Fixture geometry, distances, and passability mappings are simulated for the prototype, not verified live closures or a surveyed Malolos street network. Other assignments use the loaded graph and omit route types that graph cannot supply.
- OpenStreetMap tiles need an internet connection. Demo route geometry is schematic, drawn between approximate graph nodes, and does not claim to follow the mapped road surface. Red geometry is hidden only where it overlaps the recommended orange route, which is rendered above the alternatives.
- Staff demo incident intake is limited to the listed Bulihan locations. The public resident map does not yet enforce a verified Bulihan boundary, so staff must confirm that a submitted pin is within the barangay before using it operationally. A route is shown only if the loaded graph connects both endpoints; no schematic connector is drawn.
- The public resident portal at `/Thesis/` does not require an account and uses private report-tracking codes; staff use the separate `/Thesis/staff` sign-in.
- The dashed purple Bulihan outline is a temporary approximate display extent, not an official barangay boundary or a geofence. Reports are not rejected based on it. Replace it with an authorized boundary polygon before using boundary checks or public operational claims.
- Real database mode requires the backend, migrations 001–010, positive `distance_km` values, and actual `geometry_geojson` LineStrings populated for road edges. Migrations 003 and 004 store incident coordinates and per-edge geometry; migration 010 adds timestamps for new system-log entries without inventing timestamps for older records. Road status is derived only from coordinator-verified reports; reports expire after six hours, and missing, expired, or conflicting reports are Unknown and excluded from routing.
- The bundled database archive has no application records, and this repository does not include a road-network import pipeline. Import authorized Bulihan road-network and rescue-unit records before attempting to verify routes or dispatch units. Database setup does not invent or seed operational records.
- Staff sign-in is PostgreSQL-backed in local database mode, but this is not a production deployment. No SMS/email gateway or live CDRRMO data is configured.

## Development Checks

Run `npm run lint` and `npm run build` from this directory.
