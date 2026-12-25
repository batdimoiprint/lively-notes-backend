const userRepository = require("../repositories/user.repository.js");
const bcrypt = require("bcrypt");
const {
  generateAccessToken,
  generateRefreshToken,
  generateSocketTicket,
} = require("../middleware/jwt.config.js");
const {
  getAccessTokenCookieOptions,
  getRefreshTokenCookieOptions,
} = require("../middleware/cookie.config.js");

async function login(req, res) {
  const { code } = req.body;
  if (typeof code !== "string" || !code) {
    return res.status(400).json({ error: "Code is required" });
  }

  // Single-tenant app: the one user row holds the hashed passkey.
  const user = await userRepository.getFirstUser();
  if (!user) return res.status(400).json({ error: "Wrong code" });

  const waitSeconds = await userRepository.claimLoginAttempt(user._id);
  if (waitSeconds > 0) {
    res.set("Retry-After", String(waitSeconds));
    return res.status(429).json({ error: "Too many attempts. Try again later." });
  }

  if (!(await bcrypt.compare(code, user.code))) {
    return res.status(400).json({ error: "Wrong code" });
  }
  await userRepository.clearLoginAttempts(user._id);

  const userId = String(user._id);
  res.cookie("access_token", generateAccessToken({ userId }), getAccessTokenCookieOptions());
  res.cookie("refresh_token", generateRefreshToken({ userId }), getRefreshTokenCookieOptions());
  res.status(200).json({ message: "Success" });
}

async function getMe(req, res) {
  try {
    res.status(200).json({ userId: req.user.userId });
  } catch (error) {
    res.status(403);
    throw error;
  }
}

// WS_URL is the API Gateway socket. Without it the client uses /ws on its own
// origin, which the local server answers.
function createSocketTicket(req, res) {
  res.status(200).json({
    ticket: generateSocketTicket(req.user.userId),
    url: process.env.WS_URL || null,
  });
}

module.exports = { login, getMe, createSocketTicket };
