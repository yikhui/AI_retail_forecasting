const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32 || secret.startsWith('replace-') || secret === 'your_super_secret_key') {
    throw new Error('JWT_SECRET must be a random secret of at least 32 characters.');
}

module.exports = { secret, options: { algorithm: 'HS256', issuer: 'retail-api', audience: 'retail-app', expiresIn: '1d' } };
