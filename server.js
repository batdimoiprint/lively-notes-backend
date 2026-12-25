const path = require("path");
// ENV_FILE names the only env file to load, so a sample or review run never
// picks up real credentials from .env.local.
const envFile =
  process.env.ENV_FILE ||
  (process.env.NODE_ENV === "production"
    ? ".env"
    : process.env.NODE_ENV === "staging"
      ? ".env.staging"
      : ".env.local");
require("dotenv").config({ path: path.resolve(__dirname, envFile) });
const swaggerJsdoc = require("swagger-jsdoc");
const swaggerUi = require("swagger-ui-express");
const swaggerConfig = require("./config/swagger.config.js");
const registerRoutes = require("./routes/index.js");
const {
  createServiceApp,
  registerErrorHandlers,
  LONG_TEXT_JSON_LIMIT,
} = require("./shared/app-factory.js");

const app = createServiceApp({ jsonLimit: LONG_TEXT_JSON_LIMIT });

registerRoutes(app);

// Swagger
if (process.env.NODE_ENV === "development") {
  const swaggerSpec = swaggerJsdoc(swaggerConfig.options);
  // Only "/" serves the page, so unknown API paths still answer 404.
  app.get(
    "/",
    swaggerUi.setup(swaggerSpec, {
      requestInterceptor: (request) => {
        request.credentials = "include";
        return request;
      },
    }),
  );
  app.use(swaggerUi.serve);
}

registerErrorHandlers(app);

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const { startScheduler } = require("./service/reminderScheduler.js");
  const { attachLocalSocket } = require("./realtime/local-socket.js");

  startScheduler();
  const server = app.listen(port, () => {
    console.log(`Listening on port ${port} (${envFile})`);
  });
  attachLocalSocket(server);
}

module.exports = app;
