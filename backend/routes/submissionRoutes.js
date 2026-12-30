const express = require('express');
const router = express.Router();
const {
  createSubmission,
  getSubmissions,
  updateSubmissionStatus,
  deleteSubmission
} = require('../controllers/submissionController');
const { protect } = require('../middleware/authMiddleware');
const { uploadFields } = require('../middleware/uploadMiddleware');

// Public: authors submit without logging in
router.post('/', uploadFields.fields([
  { name: 'book_cover', maxCount: 1 },
  { name: 'author_image', maxCount: 1 },
  { name: 'about_book_pdf', maxCount: 1 },
  { name: 'ebook', maxCount: 1 }
]), createSubmission);

// Admin only: these expose or change authors' details
router.get('/', protect, getSubmissions);
router.patch('/:id', protect, updateSubmissionStatus);
router.delete('/:id', protect, deleteSubmission);

module.exports = router;
