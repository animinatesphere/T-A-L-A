const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');

const unauthorized = (res) =>
  res.status(401).json({ success: false, error: 'Not authorized' });

// Allows the request only when the token is validly signed AND belongs to an
// account that still exists in the database with the admin role. Only
// JWT_SECRET is accepted here, never the unsubscribe secrets.
const protect = async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return unauthorized(res);

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return unauthorized(res);
  }

  if (typeof decoded.id !== 'string') return unauthorized(res);

  try {
    const admin = await Admin.findById(decoded.id).select('-password');
    if (!admin) return unauthorized(res);
    if (admin.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Admin access required' });
    }
    req.admin = admin;
  } catch (error) {
    console.error(`Admin lookup failed: ${error.message}`);
    return res.status(503).json({ success: false, error: 'Could not check authorization' });
  }

  next();
};

module.exports = { protect };
