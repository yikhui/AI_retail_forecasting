const db = require('../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

exports.login = async (req, res) => {
    try {
        const { username, email, password } = req.body;
        // Support either 'username' or 'email' field from request body
        const loginIdentifier = username || email;
        
        if (!loginIdentifier || !password) {
            return res.status(400).json({ message: 'Username (or email) and password are required' });
        }

        // Fetch user from database
        const { rows: users } = await db.query(
            `SELECT u.id, u.email as username, u.password_hash, u.image_url, r.name as role 
             FROM users u 
             JOIN roles r ON u.role_id = r.id 
             WHERE LOWER(u.email) = LOWER($1)`,
            [loginIdentifier]
        );

        if (users.length === 0) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        const user = users[0];

        // Verify password
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        // Generate JWT token
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, image_url: user.image_url },
            process.env.JWT_SECRET || 'your_super_secret_key',
            { expiresIn: '1d' }
        );

        res.json({
            message: 'Login successful',
            token,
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
