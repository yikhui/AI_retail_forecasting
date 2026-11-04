const db = require('../config/db');

const ACTIONS = ['login', 'login_failed', 'login_blocked', 'logout', 'user_created', 'user_updated', 'role_changed',
    'password_reset', 'user_activated', 'user_deactivated', 'user_deleted'];

// Writes an entry with `client` so it commits or rolls back with the change it describes.
async function logActivity(client, req, { action, actor = req.user, target, details = {} }) {
    await client.query(`INSERT INTO user_activity_log (actor_id, actor_email, target_id, target_email, action, details, ip_address)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [actor?.id ?? null, actor?.username ?? actor?.email ?? null, target?.id ?? null, target?.email ?? target?.username ?? null,
        action, JSON.stringify(details), String(req.ip || req.socket?.remoteAddress || '').slice(0, 64) || null]);
}

// Sign-in events must not block authentication when logging is unavailable.
const logAuthActivity = (req, entry) => logActivity(db, req, entry)
    .catch(error => console.error('Activity log error:', error.message));

module.exports = { ACTIONS, logActivity, logAuthActivity };
