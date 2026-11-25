const jwt = require("jsonwebtoken");
const db = require("../config/db");
const auth = require("../config/auth");

exports.verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res
      .status(401)
      .json({ message: "Access denied. No token provided." });
  }

  const token = authHeader.slice(7);
  let decoded;
  try {
    decoded = jwt.verify(token, auth.secret, {
      algorithms: ["HS256"],
      issuer: auth.options.issuer,
      audience: auth.options.audience,
    });
    if (
      !Number.isInteger(decoded.id) ||
      !Number.isInteger(decoded.exp) ||
      typeof decoded.jti !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(decoded.jti)
    )
      throw new Error("Invalid claims");
  } catch {
    return res.status(401).json({ message: "Invalid or expired token." });
  }
  try {
    const { rows } = await db.query(
      `SELECT u.id, u.email AS username, u.image_url, r.name AS role, s.expires_at
            FROM auth_sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
            WHERE s.id = $1 AND s.user_id = $2 AND s.expires_at > CURRENT_TIMESTAMP AND u.is_active`,
      [decoded.jti, decoded.id],
    );
    if (!rows.length)
      return res
        .status(401)
        .json({ message: "Session expired or revoked. Please sign in again." });
    const { expires_at, ...user } = rows[0];
    req.user = { ...user, role: auth.roleLabel(user.role) };
    req.sessionId = decoded.jti;
    req.sessionExpiresAt = expires_at;
    next();
  } catch (error) {
    console.error("Session verification failed:", error.message);
    return res
      .status(503)
      .json({ message: "Unable to verify session. Please retry." });
  }
};

exports.authorizeRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ message: "Forbidden: Insufficient privileges." });
    }
    next();
  };
};
