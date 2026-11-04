const db = require('../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const auth = require('../config/auth');
const { logAuthActivity } = require('../utils/activityLog');

exports.login = async (req, res) => {
    try {
        const { username, email, password } = req.body || {};
        // Support either 'username' or 'email' field from request body
        const identifier = username || email;
        const loginIdentifier = typeof identifier === 'string' ? identifier.trim() : '';
        
        if (!loginIdentifier || typeof password !== 'string' || !password || Buffer.byteLength(password, 'utf8') > 72) {
            return res.status(400).json({ message: 'Username (or email) and password are required' });
        }

        // Fetch user from database
        const { rows: users } = await db.query(
            `SELECT u.id, u.email as username, u.password_hash, u.image_url, u.is_active, r.name as role 
             FROM users u 
             JOIN roles r ON u.role_id = r.id 
             WHERE LOWER(u.email) = LOWER($1)`,
            [loginIdentifier]
        );

        if (users.length === 0) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        const user = { ...users[0], role: auth.roleLabel(users[0].role) };

        // Verify password
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            await logAuthActivity(req, { action: 'login_failed', actor: null, target: user });
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        // Checked after the password so deactivation does not reveal which emails exist.
        if (!user.is_active) {
            await logAuthActivity(req, { action: 'login_blocked', actor: null, target: user });
            return res.status(403).json({ message: 'This account has been deactivated. Contact an administrator.' });
        }

        // Generate JWT token
        const sessionId = randomUUID();
        const token = jwt.sign({ id: user.id, role: user.role }, auth.secret, { ...auth.options, jwtid: sessionId });
        const expiresAt = new Date(jwt.decode(token).exp * 1000);
        await db.query('INSERT INTO auth_sessions (id, user_id, expires_at) VALUES ($1, $2, $3)',
            [sessionId, user.id, expiresAt]);
        await logAuthActivity(req, { action: 'login', actor: user, target: user });
        res.set('Cache-Control', 'no-store');

        res.json({
            message: 'Login successful',
            token,
            expiresAt: expiresAt.toISOString(),
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                image_url: user.image_url
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Server error during login' });
    }
};

exports.me = (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ user: req.user, expiresAt: req.sessionExpiresAt });
};

exports.logout = async (req, res) => {
    try {
        await db.query('DELETE FROM auth_sessions WHERE id = $1 AND user_id = $2', [req.sessionId, req.user.id]);
        await logAuthActivity(req, { action: 'logout', target: req.user });
        res.json({ message: 'Logout successful' });
    } catch (error) {
        console.error('Logout error:', error.message);
        res.status(503).json({ message: 'Unable to log out. Please retry.' });
    }
};

exports.uploadProfileImage = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'No image provided' });
        }
        
        const imageUrl = `http://localhost:5000/uploads/${req.file.filename}`;
        
        await db.query('UPDATE users SET image_url = $1 WHERE id = $2', [imageUrl, req.user.id]);
        
        res.json({ message: 'Profile image updated', imageUrl });
    } catch (error) {
        console.error('Upload profile image error:', error);
        res.status(500).json({ message: 'Server error uploading image' });
    }
};
