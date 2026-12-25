// The frontend calls the API through its own origin (Vite's proxy locally, the
// Vercel rewrite in production). Only origins listed in ORIGIN, separated by
// commas, may call it directly with cookies.
const allowedOrigins = (process.env.ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

module.exports = {
  origin: allowedOrigins,
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};
