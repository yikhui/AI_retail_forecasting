const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";

let calls = [],
  admins = 1,
  users = new Map(),
  fail = null,
  activity = [];
const reset = () => {
  calls = [];
  admins = 1;
  fail = null;
  activity = [];
  users = new Map([
    [
      1,
      {
        id: 1,
        first_name: "Ada",
        last_name: "Admin",
        email: "ada@example.com",
        role: "Admin",
        is_active: true,
      },
    ],
    [
      2,
      {
        id: 2,
        first_name: "Sam",
        last_name: "Manager",
        email: "sam@example.com",
        role: "store_manager",
        is_active: true,
      },
    ],
  ]);
};
async function query(sql, args = []) {
  calls.push({ sql, args });
  if (fail && sql.startsWith(fail.on)) throw fail.error;
  if (sql.startsWith("INSERT INTO user_activity_log")) {
    activity.push({
      actor: args[1],
      targetId: args[2],
      target: args[3],
      action: args[4],
      details: JSON.parse(args[5]),
    });
    return { rows: [] };
  }
  if (sql.includes("FROM user_activity_log"))
    return {
      rows: sql.startsWith("SELECT COUNT")
        ? [{ total: "1" }]
        : [{ id: 1, action: "login" }],
    };
  if (sql.startsWith("SELECT id FROM roles"))
    return { rows: [{ id: args[0][0] === "Admin" ? 1 : 2 }] };
  if (sql.startsWith("SELECT COUNT(*) AS admins"))
    return { rows: [{ admins: String(admins) }] };
  if (sql.startsWith("SELECT COUNT(*) AS total"))
    return { rows: [{ total: String(users.size) }] };
  if (sql.startsWith("INSERT INTO users")) {
    users.set(3, { id: 3, role: "Admin", is_active: true });
    return { rows: [{ id: 3 }] };
  }
  if (sql.startsWith("UPDATE users") || sql.startsWith("DELETE FROM users")) {
    const found = users.get(args.at(-1));
    return {
      rowCount: found ? 1 : 0,
      rows: found ? [{ id: found.id, email: found.email }] : [],
    };
  }
  if (sql.includes("WHERE u.id = $1"))
    return { rows: users.has(args[0]) ? [users.get(args[0])] : [] };
  if (sql.includes("ORDER BY LOWER")) return { rows: [...users.values()] };
  return { rows: [], rowCount: 0 };
}
const client = {
  query,
  release() {
    calls.push({ sql: "RELEASE" });
  },
};
require.cache[require.resolve("../config/db")] = {
  exports: { query, connect: async () => client },
};
const controller = require("../controllers/userController");

const response = () => ({
  code: 200,
  status(code) {
    this.code = code;
    return this;
  },
  set(key, value) {
    this[key] = value;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});
const admin = { id: 1, username: "ada@example.com", role: "Admin" };
const call = async (action, { params = {}, body, query: q = {} } = {}) => {
  const res = response();
  await controller[action](
    { params, body, query: q, user: admin, sessionId: "current-session" },
    res,
  );
  return res;
};
const statements = () => calls.map(({ sql }) => sql);
const valid = {
  firstName: " Lee ",
  lastName: "Tan",
  email: " Lee@Example.com ",
  role: "Store Manager",
  password: "password123",
};

test("lists users with bound search, role and status filters and server pagination", async () => {
  reset();
  const res = await call("getUsers", {
    query: {
      search: "50%_x' OR true",
      role: "Store Manager",
      status: "inactive",
      page: "2",
      limit: "20",
    },
  });
  assert.equal(res.code, 200);
  assert.equal(res["Cache-Control"], "no-store");
  assert.equal(res.body.total, 2);
  assert.equal(res.body.page, 2);
  assert.equal(res.body.limit, 20);
  assert.equal(res.body.users[1].role, "Store Manager");
  assert.ok(res.body.users.every((user) => !("password_hash" in user)));
  const list = calls.find(({ sql }) => sql.includes("ORDER BY LOWER"));
  assert.deepEqual(list.args, [
    "50%_x' OR true",
    "%50\\%\\_x' OR true%",
    ["Store Manager", "store_manager"],
    "inactive",
    20,
    20,
  ]);
  assert.doesNotMatch(list.sql, /password_hash|OR true/);
});

test("rejects invalid list filters and user input before database access", async () => {
  reset();
  for (const q of [
    { role: "Viewer" },
    { status: "deleted" },
    { page: "0" },
    { page: "1.5" },
    { limit: "1000" },
    { search: ["a"] },
    { search: "x".repeat(151) },
  ]) {
    assert.equal((await call("getUsers", { query: q })).code, 400);
  }
  for (const body of [
    undefined,
    { ...valid, firstName: " " },
    { ...valid, lastName: "x".repeat(101) },
    { ...valid, email: "not-an-email" },
    { ...valid, role: "Owner" },
    { ...valid, password: "short" },
    { ...valid, password: "é".repeat(37) },
    { ...valid, password: 12345678 },
  ]) {
    assert.equal((await call("createUser", { body })).code, 400);
  }
  for (const id of ["abc", "0", "-1", "1.5", "99999999999"])
    assert.equal((await call("deleteUser", { params: { id } })).code, 400);
  assert.equal(
    (
      await call("setStatus", {
        params: { id: "2" },
        body: { isActive: "false" },
      })
    ).code,
    400,
  );
  assert.equal(calls.length, 0);
});

test("creates users with normalized fields and a bcrypt hash, never returning it", async () => {
  reset();
  const res = await call("createUser", { body: valid });
  assert.equal(res.code, 201);
  const insert = calls.find(({ sql }) => sql.startsWith("INSERT INTO users"));
  assert.deepEqual(insert.args.slice(0, 4), [
    2,
    "Lee",
    "Tan",
    "lee@example.com",
  ]);
  assert.ok(await bcrypt.compare("password123", insert.args[4]));
  assert.doesNotMatch(JSON.stringify(res.body), /\$2[aby]\$/);
  assert.deepEqual(
    statements().filter((sql) => ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)),
    ["BEGIN", "COMMIT"],
  );
  assert.ok(statements().includes("SELECT pg_advisory_xact_lock($1)"));
});

test("duplicate emails return a conflict without database details", async () => {
  reset();
  fail = {
    on: "INSERT",
    error: Object.assign(new Error("users_email_lower_idx private"), {
      code: "23505",
    }),
  };
  const res = await call("createUser", { body: valid });
  assert.equal(res.code, 409);
  assert.doesNotMatch(res.body.message, /private|idx/);
  assert.ok(statements().includes("ROLLBACK"));
});

test("role changes revoke sessions; profile-only edits keep them; own role cannot change", async () => {
  reset();
  let res = await call("updateUser", {
    params: { id: "2" },
    body: { ...valid, role: "Admin" },
  });
  assert.equal(res.code, 200);
  assert.equal(res.body.sessionsRevoked, true);
  assert.ok(
    calls.some(
      ({ sql, args }) =>
        sql.startsWith("DELETE FROM auth_sessions") && args[0] === 2,
    ),
  );
  assert.ok(calls.some(({ sql }) => sql.includes("FOR UPDATE OF u")));
  reset();
  res = await call("updateUser", { params: { id: "2" }, body: valid });
  assert.equal(res.body.sessionsRevoked, false);
  assert.ok(
    !statements().some((sql) => sql.startsWith("DELETE FROM auth_sessions")),
  );
  reset();
  res = await call("updateUser", {
    params: { id: "1" },
    body: { ...valid, role: "Store Manager" },
  });
  assert.equal(res.code, 409);
  assert.ok(statements().includes("ROLLBACK"));
  reset();
  assert.equal(
    (await call("updateUser", { params: { id: "9" }, body: valid })).code,
    404,
  );
});

test("password reset hashes the password and revokes other sessions only", async () => {
  reset();
  const res = await call("resetPassword", {
    params: { id: "1" },
    body: { password: "new-password" },
  });
  assert.equal(res.code, 200);
  const update = calls.find(({ sql }) =>
    sql.startsWith("UPDATE users SET password_hash"),
  );
  assert.ok(await bcrypt.compare("new-password", update.args[0]));
  const revoke = calls.find(({ sql }) =>
    sql.startsWith("DELETE FROM auth_sessions"),
  );
  assert.match(revoke.sql, /id <> \$2/);
  assert.deepEqual(revoke.args, [1, "current-session"]);
  reset();
  assert.equal(
    (
      await call("resetPassword", {
        params: { id: "9" },
        body: { password: "new-password" },
      })
    ).code,
    404,
  );
});

test("deactivation revokes sessions, activation does not, and self-deactivation is blocked", async () => {
  reset();
  let res = await call("setStatus", {
    params: { id: "2" },
    body: { isActive: false },
  });
  assert.equal(res.code, 200);
  assert.ok(
    calls.some(
      ({ sql, args }) =>
        sql.startsWith("DELETE FROM auth_sessions") && args[0] === 2,
    ),
  );
  reset();
  users.get(2).is_active = false;
  res = await call("setStatus", {
    params: { id: "2" },
    body: { isActive: true },
  });
  assert.equal(res.code, 200);
  assert.ok(
    !statements().some((sql) => sql.startsWith("DELETE FROM auth_sessions")),
  );
  assert.deepEqual(
    activity.map((entry) => entry.action),
    ["user_activated"],
  );
  reset();
  res = await call("setStatus", {
    params: { id: "2" },
    body: { isActive: true },
  });
  assert.equal(res.code, 200);
  assert.ok(!statements().some((sql) => sql.startsWith("UPDATE")));
  assert.equal(activity.length, 0);
  reset();
  res = await call("setStatus", {
    params: { id: "1" },
    body: { isActive: false },
  });
  assert.equal(res.code, 409);
  assert.equal(calls.length, 0);
});

test("writes that would leave no active Admin are rolled back", async () => {
  for (const [action, options] of [
    ["setStatus", { params: { id: "2" }, body: { isActive: false } }],
    ["updateUser", { params: { id: "2" }, body: valid }],
    ["deleteUser", { params: { id: "2" } }],
  ]) {
    reset();
    admins = 0;
    const res = await call(action, options);
    assert.equal(res.code, 409);
    assert.match(res.body.message, /active Admin/);
    assert.ok(statements().includes("ROLLBACK"));
    assert.ok(!statements().includes("COMMIT"));
    assert.ok(statements().includes("RELEASE"));
  }
});

test("deletes other users, blocks self-deletion and reports missing users", async () => {
  reset();
  assert.equal((await call("deleteUser", { params: { id: "2" } })).code, 200);
  assert.ok(statements().includes("COMMIT"));
  reset();
  assert.equal((await call("deleteUser", { params: { id: "1" } })).code, 409);
  assert.equal(calls.length, 0);
  reset();
  assert.equal((await call("deleteUser", { params: { id: "9" } })).code, 404);
});

test("each change is logged in its transaction with actor, target and changed fields", async () => {
  reset();
  await call("createUser", { body: valid });
  await call("updateUser", {
    params: { id: "2" },
    body: {
      firstName: "Sam",
      lastName: "Lee",
      email: "sam@example.com",
      role: "Store Manager",
    },
  });
  await call("updateUser", {
    params: { id: "2" },
    body: {
      firstName: "Sam",
      lastName: "Manager",
      email: "sam@example.com",
      role: "Store Manager",
    },
  });
  await call("updateUser", {
    params: { id: "2" },
    body: {
      firstName: "Sam",
      lastName: "Manager",
      email: "sam@example.com",
      role: "Admin",
    },
  });
  await call("resetPassword", {
    params: { id: "2" },
    body: { password: "new-password" },
  });
  await call("setStatus", { params: { id: "2" }, body: { isActive: false } });
  await call("deleteUser", { params: { id: "2" } });
  assert.deepEqual(
    activity.map((entry) => entry.action),
    [
      "user_created",
      "user_updated",
      "role_changed",
      "password_reset",
      "user_deactivated",
      "user_deleted",
    ],
  );
  assert.ok(activity.every((entry) => entry.actor === "ada@example.com"));
  assert.deepEqual(activity[1].details, {
    changes: { lastName: { from: "Manager", to: "Lee" } },
  });
  assert.deepEqual(activity[2].details.changes.role, {
    from: "Store Manager",
    to: "Admin",
  });
  assert.deepEqual(activity.at(-1), {
    actor: "ada@example.com",
    targetId: null,
    target: "sam@example.com",
    action: "user_deleted",
    details: { userId: 2 },
  });
  assert.doesNotMatch(
    JSON.stringify(activity),
    /password123|new-password|\$2[aby]\$/,
  );
  // The entry is written before COMMIT, so a rolled-back change leaves no log entry behind.
  const sql = statements(),
    logged = sql.findLastIndex((text) =>
      text.startsWith("INSERT INTO user_activity_log"),
    );
  assert.ok(
    sql.lastIndexOf("BEGIN") < logged && logged < sql.lastIndexOf("COMMIT"),
  );
});

test("activity log lists newest entries with bound filters and rejects unknown actions", async () => {
  reset();
  let res = await call("getActivity", {
    query: { action: "role_changed", search: "ada%", page: "2" },
  });
  assert.equal(res.code, 200);
  assert.equal(res.body.total, 1);
  assert.equal(res.body.limit, 20);
  const list = calls.find(({ sql }) =>
    sql.includes("ORDER BY created_at DESC"),
  );
  assert.deepEqual(list.args, ["role_changed", "ada%", "%ada\\%%", 20, 20]);
  reset();
  for (const q of [
    { action: "hacked" },
    { action: ["login"] },
    { page: "0" },
    { search: "x".repeat(151) },
  ]) {
    assert.equal((await call("getActivity", { query: q })).code, 400);
  }
  assert.equal(calls.length, 0);
});

test("database errors return recoverable messages without private details", async () => {
  reset();
  fail = { on: "SELECT", error: new Error("private connection details") };
  const res = await call("getUsers");
  assert.equal(res.code, 500);
  assert.doesNotMatch(JSON.stringify(res.body), /private/);
});

test("every user route requires authentication and the Admin role", async () => {
  require.cache[require.resolve("../middleware/authMiddleware")] = {
    exports: {
      verifyToken(req, res, next) {
        if (!req.headers.authorization) return res.sendStatus(401);
        req.user = { id: 1, role: req.headers.authorization };
        next();
      },
      authorizeRole(...roles) {
        return (req, res, next) =>
          roles.includes(req.user.role) ? next() : res.sendStatus(403);
      },
    },
  };
  const app = require("express")();
  app.use(require("express").json());
  app.use("/api/users", require("../routes/userRoutes"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/users`;
    const routes = [
      ["GET", ""],
      ["GET", "/activity"],
      ["POST", ""],
      ["PUT", "/2"],
      ["PUT", "/2/password"],
      ["PATCH", "/2/status"],
      ["DELETE", "/2"],
    ];
    for (const [method, path] of routes) {
      assert.equal((await fetch(base + path, { method })).status, 401);
      for (const role of ["Store Manager", "Viewer"])
        assert.equal(
          (
            await fetch(base + path, {
              method,
              headers: { Authorization: role },
            })
          ).status,
          403,
        );
    }
    reset();
    assert.equal(
      (await fetch(base, { headers: { Authorization: "Admin" } })).status,
      200,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
