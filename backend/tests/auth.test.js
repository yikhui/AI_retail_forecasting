const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
let user = {
  id: 1,
  username: "admin@example.com",
  role: "Admin",
  image_url: null,
  is_active: true,
};
const sessions = new Map(),
  activity = [];
const db = {
  query: async (sql, args) => {
    if (sql.includes("user_activity_log")) {
      activity.push(args[4]);
      return { rows: [] };
    }
    if (sql.includes("password_hash"))
      return {
        rows: [{ ...user, password_hash: bcrypt.hashSync("password", 4) }],
      };
    if (sql.startsWith("INSERT")) {
      sessions.set(args[0], args[2]);
      return { rows: [] };
    }
    if (sql.startsWith("DELETE")) {
      sessions.delete(args[0]);
      return { rows: [] };
    }
    return {
      rows: sessions.has(args[0])
        ? [{ ...user, expires_at: sessions.get(args[0]) }]
        : [],
    };
  },
};
require.cache[require.resolve("../config/db")] = { exports: db };
const controller = require("../controllers/authController");
const { verifyToken, authorizeRole } = require("../middleware/authMiddleware");
const auth = require("../config/auth");
function response() {
  return {
    code: 200,
    status(code) {
      this.code = code;
      return this;
    },
    set() {},
    json(body) {
      this.body = body;
      return this;
    },
  };
}
test("login, persisted session, fresh roles, logout, replay and invalid credentials", async () => {
  let res = response();
  await controller.login(
    { body: { email: " admin@example.com ", password: "password" } },
    res,
  );
  assert.equal(res.code, 200);
  const token = res.body.token;
  assert.equal(jwt.verify(token, auth.secret).aud, "retail-app");
  const req = { headers: { authorization: `Bearer ${token}` } };
  let passed = false;
  await verifyToken(req, response(), () => {
    passed = true;
  });
  assert.ok(passed);
  assert.equal(req.user.role, "Admin");
  user = { ...user, role: "Store Manager" };
  await verifyToken(req, response(), () => {});
  res = response();
  authorizeRole("Admin")(req, res, () => assert.fail("Manager admitted"));
  assert.equal(res.code, 403);
  res = response();
  await controller.logout(req, res);
  assert.equal(res.code, 200);
  res = response();
  await verifyToken(req, res, () => assert.fail("Revoked session admitted"));
  assert.equal(res.code, 401);
  res = response();
  await controller.login(
    { body: { email: "admin@example.com", password: "wrong" } },
    res,
  );
  assert.equal(res.code, 401);
  res = response();
  await controller.login({ body: { email: {}, password: [] } }, res);
  assert.equal(res.code, 400);
  user = { ...user, is_active: false };
  try {
    res = response();
    await controller.login(
      { body: { email: "admin@example.com", password: "password" } },
      res,
    );
    assert.equal(res.code, 403);
    assert.equal(res.body.token, undefined);
    res = response();
    await controller.login(
      { body: { email: "admin@example.com", password: "wrong" } },
      res,
    );
    assert.equal(res.code, 401);
  } finally {
    user = { ...user, is_active: true };
  }
  assert.deepEqual(activity, [
    "login",
    "logout",
    "login_failed",
    "login_blocked",
    "login_failed",
  ]);
});
test("missing, forged, expired and wrong-audience JWTs are rejected", async () => {
  const tokens = [
    null,
    "forged",
    jwt.sign({ id: 1 }, auth.secret, { expiresIn: -1 }),
    jwt.sign({ id: 1 }, auth.secret, { audience: "other", expiresIn: "1h" }),
  ];
  for (const token of tokens) {
    const res = response();
    await verifyToken(
      { headers: token ? { authorization: `Bearer ${token}` } : {} },
      res,
      () => assert.fail("Invalid token admitted"),
    );
    assert.equal(res.code, 401);
  }
});
