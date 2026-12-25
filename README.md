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

# Environment Variables

Loaded from `.env` (production), `.env.staging` (staging), or `.env.local` (everything else) — see `server.js`.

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
| `DDB_TABLE_NOTES`, `DDB_TABLE_SECTIONS`, `DDB_TABLE_TODOS`, `DDB_TABLE_CALENDAR_NOTES`, `DDB_TABLE_SETTINGS`, `DDB_TABLE_PUSH_SUBSCRIPTIONS`, `DDB_TABLE_IG_POSTS`, `DDB_TABLE_USER` | DynamoDB table names |

## Secrets on Lambda

The deployed functions use the entries in `lambda/*.mjs`. Each one reads the secrets from SSM Parameter Store (SecureString parameters under `SSM_SECRETS_PATH`, for example `/lively-notes/prod/ACCESS_TOKEN_SECRET`) before it loads the matching file in `handlers/`. Local runs do not use SSM; they keep reading the `.env` files.

* Secrets in SSM: `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `APIFY_PAT`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_URL`, `VAPID_PRIVATE_KEY`. A missing one stops the function at startup.
* Function settings: handler `lambda/<name>.handler`, variable `SSM_SECRETS_PATH=/lively-notes/prod`. The role needs `ssm:GetParametersByPath` on that path.
* After changing a value in SSM, update the function configuration or redeploy. Running instances keep the old value.

# Scripts

* `scripts/grant-sync-state.sh` — run once with admin AWS credentials before deploying the DynamoDB-only code; lets the content, todos, calendar and reminder roles use the `SYNC_STATE` item in the settings table
* `scripts/backfill-ig-colors.js [--dry-run]` — fills in missing color data on Instagram posts
* `scripts/seed-job-applications.js` — seeds example job applications
