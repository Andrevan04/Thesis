# Flood Dispatch Prototype

## Presentation Mode

The presentation run uses local sample data and browser-side route/assignment calculations. It does not require the Express backend, PostgreSQL, or Python optimizer.

1. Open a terminal in `frontend`.
2. Run `npm install` if dependencies have not been installed on this computer.
3. Run `npm run present`.
4. Open the URL printed by Vite. The default is `http://127.0.0.1:5173/Thesis/`.

Presentation mode is explicitly configured in `.env.presentation` with `VITE_DEMO_MODE=true`. If port 5173 is occupied, Vite will print the alternate port it selected.

## Backend Mode

The normal frontend development and build modes use the Express API. Demo data is used only when `VITE_DEMO_MODE=true` is explicitly set.

1. Install PostgreSQL and make `pg_restore` and `psql` available in PowerShell.
2. From `backend`, copy `.env.example` to `.env.local` and replace `DB_PASSWORD` with the PostgreSQL password you set during installation. `.env.local` takes precedence over `.env`, so an existing ignored `.env` is left untouched.
3. In `backend`, run `npm install` once, then `npm run db:setup` to create `thesis_local`, restore the base schema, and apply all migrations. The command does not drop an existing database. The bundled archive has no application records; import verified Bulihan road and unit data before testing dispatch workflows.
4. Create the first Super Administrator interactively with `npm run db:bootstrap-super-admin` from `backend`. The command accepts a local database only, masks password entry, and stores a salted password hash. Do not share that password or commit it.
5. In `backend`, run `npm start`.
6. In another terminal, run `npm run dev` from `frontend`; Vite proxies `/api` requests to `http://localhost:5000`.

Check `http://localhost:5000/api/health` for database connectivity. Recommendations are calculated by the Node.js backend and require every passable road edge to have a valid `distance_km` weight. A missing weight is reported instead of being replaced with an estimated coordinate distance. The Python optimizer is not needed for the Express API.

The public resident portal is `/Thesis/`; its report form guides residents through contact details, incident details, location, and photo/review in separate steps. Residents submit without accounts and receive a private tracking code. Staff sign in at `/Thesis/staff`, which links back to resident reporting. Staff accounts and sessions are stored in PostgreSQL. The Super Administrator has all operational and account-management permissions; the regular Administrator manages staff accounts and logs but cannot edit, change the role of, enable, or disable a Super Administrator account. This restriction is enforced by the API as well as the account-management interface. Account managers can edit staff names/usernames, optionally reset passwords, change roles, and disable or re-enable eligible accounts. Password resets revoke the staff member's other sessions. Staff accounts are disabled rather than permanently deleted so audit history remains intact. This is a local prototype, not an internet-hosted service. Public deployment requires HTTPS, hosting/network configuration, and a reviewed privacy and security plan.

## Thesis Pilot and Public Launch

Use the PostgreSQL-backed mode for a controlled thesis pilot and keep the presentation dataset separate. GitHub Actions validates changes; the [Render Blueprint](render.yaml) deploys the frontend and API together on one HTTPS origin and accepts an external PostgreSQL connection such as Neon Free. GitHub Pages cannot host the API or database and is not the selected deployment target. See [docs/deployment-readiness.md](docs/deployment-readiness.md) for setup, free-tier limits, and launch gates. Public operational use remains blocked until authorized Bulihan road-network and unit data are verified.

Road status in database mode comes only from coordinator-verified reports. A verified report expires after six hours; expired, unreported, or conflicting segments are Unknown and excluded from automatic routing. The coordinator reviews pending/expired road reports on the Road network page. Barangay personnel and dispatchers can submit road reports with a camera photo. If a verified impassable report affects an active route, the backend calculates a proposed alternative without changing the confirmed dispatch; the coordinator can confirm or cancel it on the Dispatches page. A proposal is rejected if the road network has changed since review. If an assigned unit is marked Unavailable, the backend flags its active dispatch and proposes an available, capacity-eligible unit with a passable route. Reassignment is not applied until a coordinator confirms the proposal; when no eligible replacement exists, the dispatch stays flagged and the proposal explains why.

## Demo Accounts

All demo accounts use password `demo123`.

- Mara Cruz: Coordinator
- Rico Santos: Field Responder / Dispatcher
- Lia Mendoza: Administrator

## Suggested Walkthrough

1. Sign in as Mara Cruz and show the incident overview, road passability, unit status/type, and notifications.
2. Open **Dispatches**, choose **Re-optimize plan**, explain that the browser demo compares passable routes and chooses assignments by minimum total route distance, then review and confirm the plan.
3. Show road statuses and the pending/verified report workflow; presentation-mode road data is simulated.
4. Sign in as Rico Santos to show the assigned route and route-status controls.
5. Sign in as Lia Mendoza to show local demo account management and system activity.
6. Use **Reset sample** from the overview to restore the initial sample records between walkthroughs.

For the cleanest repeatable walkthrough, reset the sample before starting, use the Coordinator profile for steps 1–3, and use the Field Responder profile for step 4. The recommendation preview is a local simulation; it does not call the Python optimizer in presentation mode.

## Prototype Limitations

- Demo accounts, roles, notifications, and sample records are stored in this browser and are not secure authentication or persistent shared data.
- Sample edge distances are simulated and labeled approximate. Do not present them as surveyed road lengths or measured travel times.
- OpenStreetMap tiles need an internet connection. Presentation-mode route geometry is schematic local data; database mode requires stored per-edge geometry. The application does not find alternate street routes outside the loaded road graph.
- Adding an incident uses an external geocoder to match the selected barangay to a road node, so that step also requires an internet connection.
- Real database mode requires the backend, all migrations, and authorized road-network data with positive `distance_km` values and stored edge geometry. This repository does not include a road-network import pipeline. Road reports must be verified before an edge is considered passable.
- Staff sign-in is PostgreSQL-backed in local database mode, but this is not a production deployment and no live CDRRMO data or SMS/email gateway is configured.

## Development Checks

Run `npm run lint` and `npm run build` from this directory.
