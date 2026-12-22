const jwt = require("jsonwebtoken");
const {
  accessTokenCookieMaxAge,
  refreshTokenCookieMaxAge,
  getAccessTokenCookieOptions,
  getRefreshTokenCookieOptions,
} = require("./cookie.config.js");
let accessTokenExpiry = "7d";

const JWT_ACCESS_SECRET = process.env.ACCESS_TOKEN_SECRET;
const JWT_REFRESH_SECRET = process.env.REFRESH_TOKEN_SECRET;

if (!JWT_ACCESS_SECRET || !JWT_REFRESH_SECRET) {
  throw new Error("ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET must be set");
}

function generateAccessToken(payload) {
  return jwt.sign(payload, JWT_ACCESS_SECRET, {
    expiresIn: accessTokenExpiry,
  });
}

function generateRefreshToken(payload) {
  return jwt.sign(payload, JWT_REFRESH_SECRET, {
    expiresIn: "7d",
  });
}

async function authJWT(req, res, next) {
  if (req.method === "OPTIONS") {
    return next();
  }
  const authHeader = req.headers.authorization || req.headers.Authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.substring(7) : authHeader;
  const queryToken = req.query?.token ? String(req.query.token) : "";
  const access_token = req.cookies?.access_token || bearerToken || queryToken;
  if (!access_token)
    return res.status(403).json({ message: "No Access Token" });
  try {
    const user = await jwt.verify(
      access_token,
      JWT_ACCESS_SECRET,
    );

    req.user = user;
    // console.log(req.user.userId);
    next();
  } catch (error) {
    res.status(401).json({ message: "Invalid Token" });
  }
}

async function optionalAuthJWT(req, res, next) {
  if (req.method === "OPTIONS") {
    return next();
  }
  const authHeader = req.headers.authorization || req.headers.Authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.substring(7) : authHeader;
  const queryToken = req.query?.token ? String(req.query.token) : "";
  const access_token = req.cookies?.access_token || bearerToken || queryToken;
  if (access_token) {
    try {
      const user = await jwt.verify(access_token, JWT_ACCESS_SECRET);
      req.user = user;
    } catch (error) {
      // Ignore invalid token in optional auth
    }
  }
  next();
}

async function refreshJWT(req, res) {
  const refresh_token = req.cookies.refresh_token;

  if (!refresh_token) {
    return res.status(401).json({ message: "No Refresh Token" });
  }

  try {
    const user = await jwt.verify(
      refresh_token,
      JWT_REFRESH_SECRET,
    );
    // Refresh Access Token
    const newAccessToken = generateAccessToken({ userId: user.userId });
    res.cookie("access_token", newAccessToken, getAccessTokenCookieOptions());
    // Refresh Refresh Token
    const newRefreshToken = generateRefreshToken({ userId: user.userId });
    res.cookie("refresh_token", newRefreshToken, getRefreshTokenCookieOptions());
    res.status(200).json({ message: "Token Refreshed" });
  } catch (error) {
    res.status(403).json({ message: "Invalid Refresh Token" });
  }
}

function removeCookie(req, res, next) {
  if (req.user && req.user.userId) {
    res.clearCookie("access_token", getAccessTokenCookieOptions());
    res.clearCookie("refresh_token", getRefreshTokenCookieOptions());
    res.status(200).json({ message: "Logged out" });
  } else {
    res.sendStatus(401);
  }
}

function getTokenMaxAges() {
  return {
    accessTokenCookieMaxAge,
    refreshTokenCookieMaxAge,
  };
}

module.exports = {
  authJWT,
  optionalAuthJWT,
  refreshJWT,
  removeCookie,
  generateAccessToken,
  generateRefreshToken,
  getTokenMaxAges,
};
