const fs = require("node:fs");
const path = require("node:path");
const db = require("../config/db");
db.query(
  fs.readFileSync(
    path.join(__dirname, "../../database/user_management.sql"),
    "utf8",
  ),
)
  .then(() =>
    db.query(
      "SELECT COUNT(*) FILTER (WHERE is_active) AS active, COUNT(*) AS total FROM users",
    ),
  )
  .then(async ({ rows }) => {
    await db.query(
      "SELECT id, action, created_at FROM user_activity_log LIMIT 0",
    );
    console.log(
      `User management schema verified (${rows[0].active} of ${rows[0].total} users active; activity log ready).`,
    );
  })
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
