const db = require("../config/db");
const bcrypt = require("bcryptjs");
async function main() {
  const [email, role = "Admin", firstName = "Retail", lastName = "User"] =
    process.argv.slice(2);
  const password = process.env.RETAIL_USER_PASSWORD;
  if (!email || !password)
    throw new Error(
      "Usage: set RETAIL_USER_PASSWORD then run node scripts/create-user.js EMAIL [ROLE] [FIRST_NAME] [LAST_NAME]",
    );
  const hash = await bcrypt.hash(password, 12);
  const result = await db.query(
    "INSERT INTO users (role_id, first_name, last_name, email, password_hash) SELECT id, $1, $2, $3, $4 FROM roles WHERE name IN ($5, $6) RETURNING id",
    [
      firstName,
      lastName,
      email,
      hash,
      role,
      role.toLowerCase().replace(" ", "_"),
    ],
  );
  if (!result.rowCount) throw new Error("Role not found; seed roles first.");
  console.log("Created user", result.rows[0].id);
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
