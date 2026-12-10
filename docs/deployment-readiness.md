# Controlled Pilot and Public Launch Readiness

## Recommended thesis setup

Use the PostgreSQL-backed application for the thesis pilot on a controlled machine or private institutional network. Keep the presentation mode as a separate, clearly labeled test path. Do not use the approximate presentation graph, sample reports, or sample units for actual response decisions.

The current local database may be healthy while still lacking operational data. Before any route or dispatch is used operationally, the authorized road network, edge distances and geometry, verified road status, unit stations, capacities, and availability must be entered and checked with the responsible Bulihan/CDRRMO personnel.

## Public deployment architecture

The application is prepared for a single-origin Render deployment using the repository [Blueprint](../render.yaml) and [Dockerfile](../Dockerfile). The container builds the React frontend and serves it from Express; the app connects to an external Neon PostgreSQL database using TLS. This keeps `/api` calls and the `SameSite=Strict; Secure` staff session cookie on the same HTTPS origin without requiring a custom domain. GitHub Actions validates code; Render deploys from the connected repository after checks pass.

To deploy, create a Neon Free PostgreSQL project, then create a Render account, connect the GitHub repository, and create a Blueprint from `render.yaml`. Copy Neon's direct connection string into the Render `DATABASE_URL` secret; do not send it in chat or commit it. Use the direct endpoint because database initialization uses a PostgreSQL advisory lock. `PGSSLMODE=require` enforces TLS. The container uses `pg_restore` 18 to load the checked-in base schema into a new empty database, then applies migrations 001–010. Existing application records are preserved; the schema archive contains no real operational records.

After the service reports healthy, create the initial Super Administrator from a trusted local terminal using `npm --prefix backend run db:bootstrap-super-admin:remote`, with the Neon `DATABASE_URL` and `PGSSLMODE=require` set in that terminal. The bootstrap prompts for the admin password and is not exposed as an HTTP endpoint. Render's Free web service does not provide an interactive Shell. Keep database and admin credentials in private environment settings, never in the frontend build or repository.

The Blueprint uses Render's Free web service and does not create a database. Render Free services can sleep after inactivity; Neon Free scales compute to zero after inactivity, has a 1 GB per-project storage cap and 5 GB of monthly public network transfer, and does not provide a production uptime guarantee. Treat this as a thesis demo or small controlled pilot, export data regularly, and review current [Render Free limitations](https://render.com/docs/free) and [Neon pricing](https://neon.com/pricing). Do not use free-tier hosting as the sole system for real emergency response or sensitive long-term data collection.

The Express app currently serves a restrictive Content Security Policy that allows the map tiles, font assets, geocoding, and routing providers it uses. Review those providers' current service terms, privacy implications, attribution, and usage limits before public use; replace endpoints if required. The Render-generated service URL avoids cross-site cookies but does not make the prototype operationally approved.

## Production environment

Render's Blueprint configures `NODE_ENV`, `HOST`, `PGSSLMODE`, `TRUST_PROXY_HOPS`, and the private database connection. `RENDER_EXTERNAL_URL` supplies the exact HTTPS origin used by the app. For other hosting platforms, configure equivalent values in the provider's secret/environment settings, not in committed files:

- `NODE_ENV=production`
- `DATABASE_URL` for the production database, or the `DB_*` connection settings
- `FRONTEND_ORIGIN=https://your-approved-domain` (comma-separated exact HTTPS origins only when more than one frontend origin is required)
- `HOST=0.0.0.0` only when the platform requires the process to bind to its container interface; otherwise keep the API bound privately and proxy to it
- `TRUST_PROXY_HOPS` set to the exact number of trusted reverse proxies, only when deployed behind those proxies
- `PGSSLROOTCERT` or the database provider's documented TLS configuration when required

The production backend requires database connection settings, database TLS, and an HTTPS frontend origin. On Render, the app derives that origin from the platform's `RENDER_EXTERNAL_URL`; other hosts must set `FRONTEND_ORIGIN` explicitly. Never place database connection strings or credentials in frontend `VITE_*` variables.

Production cookies are Secure, HttpOnly, and SameSite=Strict. Login, public report submission, and tracking-code lookup have per-IP rate limits. If running multiple backend replicas, configure a shared rate-limit store and configure the trusted proxy chain; the built-in in-memory limiter is for a single instance. Do not add a public bootstrap endpoint or place staff credentials in the repository. Use a unique long password, verify recovery and backup procedures, and create individual staff accounts with least privilege.

## Launch gates

Do not announce public operational use until all applicable gates pass:

1. Obtain deployment, privacy, and data-processing approval from the responsible organization; confirm the public reporting notice and retention policy.
2. Load and independently verify the Bulihan-only road nodes, connections, distances, geometry, and unit station/capacity data. Keep provenance and date of verification.
3. Verify current road reports and unit availability with authorized personnel. Unknown or expired roads must remain excluded from automatic routing.
4. Configure HTTPS, exact CORS origin, secure proxy/network rules, database TLS, secrets, backups, monitoring, and an incident-response contact.
5. Review the external map/geocoding/routing provider policies and configure appropriate privacy controls, limits, and attribution.
6. Test each staff role, resident report submission/tracking, camera permission, audit logs, notifications, dispatch confirmation, and failure recovery using a separate test database and labeled test records.
7. Conduct a supervised workflow validation with intended personnel. Do not use recommendations as real dispatch instructions until the organization explicitly approves the system and data.

## Verification commands

Run `npm test` from `backend`, then `npm run lint` and `npm run build` from `frontend`. Confirm `GET /api/health` reports PostgreSQL connectivity on the deployed environment. A healthy API/database check alone does not mean operational data or dispatch readiness has been validated.
