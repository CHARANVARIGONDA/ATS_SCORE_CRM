import jwt from "jsonwebtoken";

const COOKIE_NAME = "ats_admin_token";

export function getJwtSecret() {
  return process.env.JWT_SECRET || "ats_crm_dev_secret_change_in_production_2026";
}

export function signAdminToken(admin) {
  return jwt.sign(
    { adminId: admin.id, email: admin.email, name: admin.name },
    getJwtSecret(),
    { expiresIn: "12h" }
  );
}

export function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 12 * 60 * 60 * 1000,
    path: "/",
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: "/" });
}

export function requireAdmin(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    const payload = jwt.verify(token, getJwtSecret());
    req.admin = payload;
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired session" });
  }
}
