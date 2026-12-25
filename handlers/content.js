const path = require("path");
const envFile =
  process.env.NODE_ENV === "production"
    ? ".env"
    : process.env.NODE_ENV === "staging"
      ? ".env.staging"
      : ".env.local";
require("dotenv").config({ path: path.resolve(__dirname, "../", envFile) });

const serverless = require("serverless-http");
const {
  createServiceApp,
  registerErrorHandlers,
  LONG_TEXT_JSON_LIMIT,
} = require("../shared/app-factory.js");
const { authJWT } = require("../middleware/jwt.config.js");

const app = createServiceApp({ jsonLimit: LONG_TEXT_JSON_LIMIT });

// Import Routes
const notesRouter = require("../routes/notes.routes.js");
const sectionsRouter = require("../routes/sections.routes.js");
const jobApplicationsRouter = require("../routes/jobApplications.routes.js");
const vaultRouter = require("../routes/vault.routes.js");
const edenEntriesRouter = require("../routes/edenEntries.routes.js");

// Register Routes
app.use(authJWT);
app.use(["/api/job-applications", "/job-applications"], jobApplicationsRouter);
app.use(["/api/notes", "/notes"], notesRouter);
app.use(["/api/sections", "/sections"], sectionsRouter);
app.use(["/api/vault", "/vault"], vaultRouter);
app.use(["/api/eden", "/eden"], edenEntriesRouter);

registerErrorHandlers(app);

const handler = serverless(app);

module.exports = { app, handler };
