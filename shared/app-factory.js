const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const corsOptions = require("../config/cors.config.js");

// For routes that store long text. DynamoDB stops at 400KB per item, so this
// leaves room for the other fields.
const LONG_TEXT_JSON_LIMIT = "380kb";

function createServiceApp({ jsonLimit = "10kb" } = {}) {
  const app = express();

  // Enable trust proxy for AWS API Gateway / CloudFront X-Forwarded-For headers
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    // Normalize trailing slashes (e.g., /api/notes/ -> /api/notes)
    if (req.url && req.path && req.path.length > 1 && req.path.endsWith("/")) {
      const query = req.url.slice(req.path.length);
      req.url = req.path.slice(0, -1) + query;
    }
    next();
  });

  app.use(cors(corsOptions));

  app.use(helmet({
    crossOriginResourcePolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginEmbedderPolicy: false,
  }));

  if (process.env.NODE_ENV !== "development") {
    const limiter = rateLimit({
      windowMs: 1 * 60 * 1000,
      max: 200,
      standardHeaders: true,
      legacyHeaders: false,
      validate: { xForwardedForHeader: false, forwardedHeader: false },
      message: { error: "Too many requests. Try again later." }
    });
    app.use(limiter);
  }

  // JSON only. Accepting HTML form posts would let another site submit one
  // with this app's cookies.
  app.use(express.json({ limit: jsonLimit }));
  app.use((req, res, next) => {
    // Express 5 leaves the body undefined when there is none.
    req.body ??= {};
    next();
  });

  if (process.env.NODE_ENV === "development") {
    app.use(morgan("dev"));
  } else {
    app.use(morgan("combined"));
  }

  app.use(cookieParser());

  return app;
}

function registerErrorHandlers(app) {
  app.use((req, res) => {
    res.status(404).json({ error: "Route not found" });
  });

  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    if (res.headersSent) return next(err);
    res.status(status).json({
      // Messages from failed AWS calls name tables and roles.
      error: status < 500 ? err.message : "Internal Server Error",
      ...err.details,
    });
  });
}

module.exports = { createServiceApp, registerErrorHandlers, LONG_TEXT_JSON_LIMIT };
