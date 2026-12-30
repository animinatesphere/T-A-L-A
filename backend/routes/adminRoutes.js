const express = require('express');
const router = express.Router();
const {
  loginAdmin,
  getAdminProfile,
} = require('../controllers/adminController');
const { protect } = require('../middleware/authMiddleware');

// Admin accounts are created with scripts/createAdmin.js, never over HTTP
router.post('/login', loginAdmin);
router.get('/profile', protect, getAdminProfile);

module.exports = router;
