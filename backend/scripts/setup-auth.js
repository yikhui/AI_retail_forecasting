const fs = require("node:fs");
const path = require("node:path");
const db = require("../config/db");
db.query(
  fs.readFileSync(
    path.join(__dirname, "../../database/auth_sessions.sql"),
    "utf8",
  ),
)
  .then(() =>
    db.query("SELECT id, user_id, expires_at FROM auth_sessions LIMIT 0"),
  )
  .then(() => console.log("Authentication session schema verified."))
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
