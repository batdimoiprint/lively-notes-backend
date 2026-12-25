# Lively Notes — Backend

Minimal Express.js backend for the Lively Notes app implementing notes CRUD, Cloudinary image listing, and app settings.

> Personal pet project — I build and modify this manually, using an AI as a strict teacher to guide and critique my approach. lol

# Things Implemented
* Express JS (really want to migrate to typescript soon, i hate guessing)
* Routers
* Controllers
* Swagger UI
* Env Variables
* Middleware
* CORS
* JWT Token
* Cookie Parser
* Cloudinary
* DynamoDB data layer (`repositories/`)
* Live updates over WebSocket
* Read-only API for the Markdown memory vault
* EDEN notebook (daily standup entries)

# Local development

Local work uses DynamoDB Local in Docker, never the live tables.

```bash
npm install
npm run db:start     # DynamoDB Local on port 8010
npm run db:sample    # invented data, login code 123456
npm run dev:sample   # API on port 3100, restarts on changes
npm test             # end-to-end checks in their own database
```

To try a version with your own data, create `.env.review` (ignored by git) from `.env.sample`: set `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` to `review`, `LIVE_AWS_PROFILE` to a profile that can read the live tables, another `PORT`, and new token secrets. `npm run db:review` copies the live tables one way, and `npm run dev:review` starts the API on the copy. Nothing is ever written back.

# Live updates

Each change goes through `broadcastSyncEvent()` in `service/sync.service.js`. It stores the last event for clients that poll `GET /api/notes/sync-status` and sends `{"type":"sync","domain","action","id","timestamp"}` to every open socket.

* Clients call `POST /api/auth/ws-ticket` with their session and open a socket with the ticket within 60 seconds. `{"action":"ping"}` is answered with `{"type":"pong"}`.
* Locally, `realtime/local-socket.js` serves `/ws` on the API's own port.
* On AWS, an API Gateway WebSocket API holds the sockets. `handlers/socket.js` keeps the list of them in DynamoDB, and `realtime/gateway-socket.js` posts to each one. `WS_URL` switches this on.

# Memory vault

`GET /api/vault/files` lists the Markdown files and `GET /api/vault/file?path=` returns one. Both need a session, and nothing is ever written. The files come from an S3 bucket (`VAULT_S3_BUCKET`) or a local folder (`VAULT_DIR`).

# EDEN notebook

`/api/eden` stores the daily standup entries: `GET` lists them, newest day first, and `POST`, `PATCH`, and `DELETE` change one. `POST /api/eden/import` takes up to 100 existing entries and never replaces a stored entry with an older version, so it is safe to repeat. `scripts/import-eden.js` does the same from a JSON file.

# Environment Variables

Loaded from `.env` (production), `.env.staging` (staging), or `.env.local` (everything else) — see `server.js`. `ENV_FILE` names another file, and then only that one is read.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port for local runs |
| `ORIGIN` | Allowed CORS origin |
| `NODE_ENV` | `development` / `staging` / `production` |
| `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET` | JWT signing secrets |
| `CLOUDINARY_URL`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_CLOUD_NAME` | Cloudinary |
| `APIFY_URL`, `APIFY_USER_ID`, `APIFY_PAT` | Apify Instagram scraper |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web push |
| `AWS_REGION` | DynamoDB region for local runs (`ap-southeast-1`); reserved/auto-set on Lambda |
| `DDB_TABLE_NOTES`, `DDB_TABLE_SECTIONS`, `DDB_TABLE_TODOS`, `DDB_TABLE_CALENDAR_NOTES`, `DDB_TABLE_SETTINGS`, `DDB_TABLE_PUSH_SUBSCRIPTIONS`, `DDB_TABLE_IG_POSTS`, `DDB_TABLE_USER`, `DDB_TABLE_JOB_APPLICATIONS`, `DDB_TABLE_SOCKET_CONNECTIONS`, `DDB_TABLE_EDEN_ENTRIES` | DynamoDB table names. The defaults are in `db/dynamo.js` |
| `WS_URL` | WebSocket address on AWS (`wss://…/prod`). Leave it out locally |
| `VAULT_S3_BUCKET` or `VAULT_DIR` | Where the memory vault is. `VAULT_AWS_PROFILE` names the profile for the bucket on local runs |

## Secrets on Lambda

The deployed functions use the entries in `lambda/*.mjs`. Each one reads the secrets from SSM Parameter Store (SecureString parameters under `SSM_SECRETS_PATH`, for example `/lively-notes/prod/ACCESS_TOKEN_SECRET`) before it loads the matching file in `handlers/`. Local runs do not use SSM; they keep reading the `.env` files.

* Secrets in SSM: `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `APIFY_PAT`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_URL`, `VAPID_PRIVATE_KEY`. A missing one stops the function at startup.
* Function settings: handler `lambda/<name>.handler`, variable `SSM_SECRETS_PATH=/lively-notes/prod`. The role needs `ssm:GetParametersByPath` on that path.
* After changing a value in SSM, update the function configuration or redeploy. Running instances keep the old value.

# Deployment package

`npm run build:lambda` bundles each entry in `lambda/` into one file and writes the package to `dist/`. A cold function then reads one file instead of several hundred. `deploy.yml` runs it on every push to `master`. `bcrypt` is copied as a package, because it loads a compiled binary; list other packages like it in `scripts/build-lambda.mjs`. The tests run the source, so `npm run check:lambda` then loads each bundled function once, and the deployment stops if one fails.

# Scripts

* `scripts/build-lambda.mjs` — builds the deployment package (`npm run build:lambda`)
* `scripts/check-lambda.mjs` — loads each function of that package once (`npm run check:lambda`)
* `scripts/aws-setup.sh` — run with admin AWS credentials before merging; creates the WebSocket API with its function and connection table, the EDEN table, the vault and EDEN routes, and the permissions for them
* `scripts/local-db.js` — fills DynamoDB Local (`npm run db:sample`, `npm run db:review`)
* `scripts/import-eden.js <file>` — stores EDEN notebook entries from a JSON file
* `scripts/backfill-ig-colors.js [--dry-run]` — fills in missing color data on Instagram posts
* `scripts/seed-job-applications.js` — seeds example job applications
