const bcrypt = require("bcryptjs");
const db = require("../config/db");
const auth = require("../config/auth");
const { ACTIONS, logActivity } = require("../utils/activityLog");

const ROLES = {
  Admin: ["Admin", "admin"],
  "Store Manager": ["Store Manager", "store_manager"],
};
const ADMIN_ROLES = ROLES.Admin;
const PAGE_SIZES = [10, 20, 50];
const USER_WRITE_LOCK = 724019;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const columns = `u.id, u.first_name, u.last_name, u.email, u.image_url, u.is_active, u.created_at, r.name AS role`;
const present = (user) => ({ ...user, role: auth.roleLabel(user.role) });
const text = (value) => (typeof value === "string" ? value.trim() : "");
const likePattern = (value) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

class InputError extends Error {}
class ConflictError extends Error {}

function parseId(value) {
  const id = Number(value);
  if (
    !/^\d+$/.test(String(value)) ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    id > 2147483647
  )
    throw new InputError("Invalid user ID");
  return id;
}

function parsePassword(value) {
  if (
    typeof value !== "string" ||
    value.length < 8 ||
    Buffer.byteLength(value, "utf8") > 72
  ) {
    throw new InputError(
      "Password must be at least 8 characters and at most 72 bytes",
    );
  }
  return value;
}

function parseProfile(body = {}) {
  const firstName = text(body.firstName),
    lastName = text(body.lastName),
    email = text(body.email).toLowerCase();
  if (
    !firstName ||
    firstName.length > 100 ||
    !lastName ||
    lastName.length > 100
  )
    throw new InputError(
      "First and last name are required (up to 100 characters each)",
    );
  if (!EMAIL.test(email) || email.length > 150)
    throw new InputError("Enter a valid email address (up to 150 characters)");
  if (!Object.hasOwn(ROLES, body.role))
    throw new InputError("Role must be Admin or Store Manager");
  return { firstName, lastName, email, role: body.role };
}

async function roleId(client, role) {
  const { rows } = await client.query(
    "SELECT id FROM roles WHERE name = ANY($1::text[]) ORDER BY id LIMIT 1",
    [ROLES[role]],
  );
  if (!rows.length)
    throw new ConflictError(`The ${role} role is missing; seed roles first.`);
  return rows[0].id;
}

async function write(work) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [USER_WRITE_LOCK]);
    const result = await work(client);
    const { rows } = await client.query(
      `SELECT COUNT(*) AS admins FROM users u JOIN roles r ON r.id = u.role_id
            WHERE u.is_active AND r.name = ANY($1::text[])`,
      [ADMIN_ROLES],
    );
    if (!Number(rows[0].admins))
      throw new ConflictError("At least one active Admin account is required.");
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function findUser(client, id, lock = false) {
  const { rows } = await client.query(
    `SELECT ${columns} FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1${lock ? " FOR UPDATE OF u" : ""}`,
    [id],
  );
  return rows[0];
}

function fail(res, error, action) {
  if (error instanceof InputError)
    return res.status(400).json({ message: error.message });
  if (error instanceof ConflictError)
    return res.status(409).json({ message: error.message });
  if (error.code === "23505")
    return res
      .status(409)
      .json({ message: "Another user already uses this email address." });
  console.error(`User ${action} error:`, error.message);
  res
    .status(500)
    .json({ message: `Unable to ${action} the user. Please try again.` });
}

exports.getUsers = async (req, res) => {
  try {
    const {
      search = "",
      role = "",
      status = "all",
      page = "1",
      limit = "10",
    } = req.query;
    if (
      [search, role, status, page, limit].some(
        (value) => typeof value !== "string",
      )
    )
      throw new InputError("Invalid filters");
    if (search.length > 150)
      throw new InputError("Search must be at most 150 characters");
    if (role && !Object.hasOwn(ROLES, role))
      throw new InputError("Unknown role");
    if (!["all", "active", "inactive"].includes(status))
      throw new InputError("Status must be all, active or inactive");
    const pageNumber = Number(page),
      pageSize = Number(limit);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 100000)
      throw new InputError("Invalid page");
    if (!PAGE_SIZES.includes(pageSize))
      throw new InputError("Page size must be 10, 20 or 50");

    const where = `WHERE ($1 = '' OR u.email ILIKE $2 OR (u.first_name || ' ' || u.last_name) ILIKE $2)
            AND ($3::text[] IS NULL OR r.name = ANY($3::text[]))
            AND ($4 = 'all' OR u.is_active = ($4 = 'active'))`;
    const term = search.trim();
    const args = [term, likePattern(term), role ? ROLES[role] : null, status];
    const [
      { rows: users },
      {
        rows: [count],
      },
    ] = await Promise.all([
      db.query(
        `SELECT ${columns} FROM users u JOIN roles r ON r.id = u.role_id ${where}
                ORDER BY LOWER(u.first_name), LOWER(u.last_name), u.id LIMIT $5 OFFSET $6`,
        [...args, pageSize, (pageNumber - 1) * pageSize],
      ),
      db.query(
        `SELECT COUNT(*) AS total FROM users u JOIN roles r ON r.id = u.role_id ${where}`,
        args,
      ),
    ]);
    res.set("Cache-Control", "no-store");
    res.json({
      users: users.map(present),
      total: Number(count.total),
      page: pageNumber,
      limit: pageSize,
    });
  } catch (error) {
    fail(res, error, "load");
  }
};

exports.createUser = async (req, res) => {
  try {
    const profile = parseProfile(req.body);
    const hash = await bcrypt.hash(parsePassword(req.body?.password), 12);
    const user = await write(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO users (role_id, first_name, last_name, email, password_hash, is_active)
                VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING id`,
        [
          await roleId(client, profile.role),
          profile.firstName,
          profile.lastName,
          profile.email,
          hash,
        ],
      );
      const created = await findUser(client, rows[0].id);
      await logActivity(client, req, {
        action: "user_created",
        target: created,
        details: { role: profile.role },
      });
      return created;
    });
    res.status(201).json({ message: "User created", user: present(user) });
  } catch (error) {
    fail(res, error, "create");
  }
};

exports.updateUser = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const profile = parseProfile(req.body);
    const result = await write(async (client) => {
      const current = await findUser(client, id, true);
      if (!current) return null;
      const roleChanged = auth.roleLabel(current.role) !== profile.role;
      if (roleChanged && id === req.user.id)
        throw new ConflictError("You cannot change your own role.");
      await client.query(
        "UPDATE users SET first_name = $1, last_name = $2, email = $3, role_id = $4 WHERE id = $5",
        [
          profile.firstName,
          profile.lastName,
          profile.email,
          await roleId(client, profile.role),
          id,
        ],
      );

      if (roleChanged)
        await client.query("DELETE FROM auth_sessions WHERE user_id = $1", [
          id,
        ]);
      const changes = {};
      for (const [field, from, to] of [
        ["firstName", current.first_name, profile.firstName],
        ["lastName", current.last_name, profile.lastName],
        ["email", current.email, profile.email],
        ["role", auth.roleLabel(current.role), profile.role],
      ]) {
        if (from !== to) changes[field] = { from, to };
      }
      if (Object.keys(changes).length) {
        await logActivity(client, req, {
          action: roleChanged ? "role_changed" : "user_updated",
          target: { id, email: profile.email },
          details: { changes },
        });
      }
      return { user: await findUser(client, id), sessionsRevoked: roleChanged };
    });
    if (!result) return res.status(404).json({ message: "User not found" });
    res.json({
      message: "User updated",
      ...result,
      user: present(result.user),
    });
  } catch (error) {
    fail(res, error, "update");
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const hash = await bcrypt.hash(parsePassword(req.body?.password), 12);
    const found = await write(async (client) => {
      const { rows } = await client.query(
        "UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING id, email",
        [hash, id],
      );
      if (!rows.length) return false;
      await client.query(
        "DELETE FROM auth_sessions WHERE user_id = $1 AND id <> $2",
        [id, req.sessionId],
      );
      await logActivity(client, req, {
        action: "password_reset",
        target: rows[0],
      });
      return true;
    });
    if (!found) return res.status(404).json({ message: "User not found" });
    res.json({
      message:
        "Password reset. The user has been signed out of other sessions.",
    });
  } catch (error) {
    fail(res, error, "reset the password of");
  }
};

exports.setStatus = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const isActive = req.body?.isActive;
    if (typeof isActive !== "boolean")
      throw new InputError("isActive must be true or false");
    if (id === req.user.id && !isActive)
      throw new ConflictError("You cannot deactivate your own account.");
    const user = await write(async (client) => {
      const current = await findUser(client, id, true);
      if (!current) return null;
      if (current.is_active === isActive) return current;
      await client.query("UPDATE users SET is_active = $1 WHERE id = $2", [
        isActive,
        id,
      ]);
      if (!isActive)
        await client.query("DELETE FROM auth_sessions WHERE user_id = $1", [
          id,
        ]);
      await logActivity(client, req, {
        action: isActive ? "user_activated" : "user_deactivated",
        target: current,
      });
      return findUser(client, id);
    });
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({
      message: isActive ? "User activated" : "User deactivated and signed out",
      user: present(user),
    });
  } catch (error) {
    fail(res, error, "update the status of");
  }
};

exports.deleteUser = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === req.user.id)
      throw new ConflictError("You cannot delete your own account.");
    const found = await write(async (client) => {
      const { rows } = await client.query(
        "DELETE FROM users WHERE id = $1 RETURNING email",
        [id],
      );
      if (rows.length)
        await logActivity(client, req, {
          action: "user_deleted",
          target: { email: rows[0].email },
          details: { userId: id },
        });
      return rows.length > 0;
    });
    if (!found) return res.status(404).json({ message: "User not found" });
    res.json({ message: "User deleted" });
  } catch (error) {
    fail(res, error, "delete");
  }
};

exports.getActivity = async (req, res) => {
  try {
    const { action = "", search = "", page = "1" } = req.query;
    if ([action, search, page].some((value) => typeof value !== "string"))
      throw new InputError("Invalid filters");
    if (action && !ACTIONS.includes(action))
      throw new InputError("Unknown activity type");
    if (search.length > 150)
      throw new InputError("Search must be at most 150 characters");
    const pageNumber = Number(page),
      pageSize = 20;
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 100000)
      throw new InputError("Invalid page");
    const where = `WHERE ($1 = '' OR action = $1) AND ($2 = '' OR actor_email ILIKE $3 OR target_email ILIKE $3)`;
    const term = search.trim();
    const args = [action, term, likePattern(term)];
    const [
      { rows: entries },
      {
        rows: [count],
      },
    ] = await Promise.all([
      db.query(
        `SELECT id, actor_email, target_email, action, details, ip_address, created_at FROM user_activity_log ${where}
                ORDER BY created_at DESC, id DESC LIMIT $4 OFFSET $5`,
        [...args, pageSize, (pageNumber - 1) * pageSize],
      ),
      db.query(
        `SELECT COUNT(*) AS total FROM user_activity_log ${where}`,
        args,
      ),
    ]);
    res.set("Cache-Control", "no-store");
    res.json({
      entries,
      total: Number(count.total),
      page: pageNumber,
      limit: pageSize,
    });
  } catch (error) {
    fail(res, error, "load activity for");
  }
};
