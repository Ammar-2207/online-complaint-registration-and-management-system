import mongoose from 'mongoose';
import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import Complaint from '../models/Complaint.js';
import User from '../models/User.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Multer config for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '../uploads/'));
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// File filter to only allow specific file types
const fileFilter = (req, file, cb) => {
  // Allowed file types
  const allowedTypes = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'image/jpeg', 'image/jpg'];
  
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only PDF, DOC, DOCX, PNG, JPG files are allowed.'), false);
  }
};

const upload = multer({ 
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  }
});

// ▶ GET all complaints (Admin only)
router.get('/all', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const complaints = await Complaint.find().sort({ createdAt: -1 });
    
    // Fetch user information for each complaint
    const transformedComplaints = await Promise.all(complaints.map(async (complaint) => {
      const complaintObj = complaint.toObject();
      if (complaintObj.userId) {
        const user = await User.findById(complaintObj.userId);
        if (user) {
          complaintObj.userName = user.name;
          complaintObj.userEmail = user.email;
        } else {
          complaintObj.userName = 'Unknown User';
          complaintObj.userEmail = '';
        }
      } else {
        complaintObj.userName = 'Unknown User';
        complaintObj.userEmail = '';
      }
      return complaintObj;
    }));
    
    res.json(transformedComplaints);
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ GET complaints of logged-in user
router.get('/my', authenticateToken, async (req, res) => {
  try {
    const complaints = await Complaint.find({ userId: req.user.id }).sort({ createdAt: -1 });
    res.json(complaints);
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ GET complaints assigned to the logged-in agent
router.get('/assigned', authenticateToken, async (req, res) => {
  try {
    // Find complaints where handlerName matches agent's name or id
    const complaints = await Complaint.find({
      $or: [
        { handlerName: req.user.name },
        { handlerName: req.user.id }
      ]
    }).sort({ createdAt: -1 });
    
    // Fetch user information for each complaint
    const transformedComplaints = await Promise.all(complaints.map(async (complaint) => {
      const complaintObj = complaint.toObject();
      if (complaintObj.userId) {
        const user = await User.findById(complaintObj.userId);
        if (user) {
          complaintObj.userName = user.name;
          complaintObj.userEmail = user.email;
        } else {
          complaintObj.userName = 'Unknown User';
          complaintObj.userEmail = '';
        }
      } else {
        complaintObj.userName = 'Unknown User';
        complaintObj.userEmail = '';
      }
      return complaintObj;
    }));
    
    res.json(transformedComplaints);
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ GET single complaint
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Not found' });

    if (complaint.userId.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json(complaint);
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ POST new complaint
const uploadMiddleware = upload.single('attachment');

router.post('/', authenticateToken, (req, res, next) => {
  uploadMiddleware(req, res, function (err) {
    if (err) {
      console.error('💥 Multer error:', err);
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'File too large. Maximum size is 5MB.' });
      }
      if (err.message.includes('Invalid file type')) {
        return res.status(400).json({ message: err.message });
      }
      return res.status(400).json({ message: 'File upload failed', error: err.message });
    }
    next();
  });
}, async (req, res) => {
  try {
    console.log('BODY:', req.body);
    console.log('FILE:', req.file);
    console.log('USER FROM TOKEN:', req.user);

    const { title, description, category } = req.body;
    const attachment = req.file ? req.file.filename : null;

    const complaint = new Complaint({
      title,
      description,
      category,
     userId:(req.user.id),
      attachment
    });

    const saved = await complaint.save();
    res.status(201).json({ message: 'Complaint submitted successfully', complaint: saved });
  } catch (err) {
    console.error('💥 Final Catch Error:', err);
    res.status(400).json({ message: 'Server error', error: err.message });
  }
});


// ▶ PATCH update complaint (Admin or assigned agent)
router.patch('/:id', authenticateToken, async (req, res) => {
  try {
    const { status, adminComment, handlerName } = req.body;
    
    // Find the complaint first to check permissions
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }

    // Check if user has permission to update this complaint
    const isAdmin = req.user.role === 'admin';
    const isAssignedAgent = complaint.handlerName === req.user.name || complaint.handlerName === req.user.id;
    
    if (!isAdmin && !isAssignedAgent) {
      return res.status(403).json({ message: 'Access denied. Only admin or assigned agent can update this complaint.' });
    }

    // Agents can only update status, admins can update everything
    const updateData = {
      updatedAt: new Date()
    };

    if (isAdmin) {
      // Admin can update everything
      if (status) updateData.status = status;
      if (adminComment) updateData.adminComment = adminComment;
      if (handlerName) updateData.handlerName = handlerName;
    } else {
      // Agent can only update status
      if (status) updateData.status = status;
    }

    const updated = await Complaint.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    );

    res.json({ message: 'Complaint updated successfully', complaint: updated });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ DELETE complaint (Admin only)
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const deleted = await Complaint.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Complaint not found' });

    res.json({ message: 'Complaint deleted successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ GET statistics
router.get('/stats/overview', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const total = await Complaint.countDocuments();
    const pending = await Complaint.countDocuments({ status: 'pending' });
    const inProgress = await Complaint.countDocuments({ status: 'in-progress' });
    const resolved = await Complaint.countDocuments({ status: 'resolved' });

    res.json({ total, pending, inProgress, resolved });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ GET messages for a complaint
router.get('/:id/messages', authenticateToken, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
    // Only allow the assigned agent, admin, or the complaint's user
    if (
      req.user.role !== 'admin' &&
      complaint.userId !== req.user.id &&
      complaint.handlerName !== req.user.name &&
      complaint.handlerName !== req.user.id
    ) {
      return res.status(403).json({ message: 'Access denied' });
    }
    res.json({ messages: complaint.messages || [] });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// ▶ POST a new message to a complaint
router.post('/:id/messages', authenticateToken, async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ message: 'Message text required' });
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
    // Only allow the assigned agent, admin, or the complaint's user
    if (
      req.user.role !== 'admin' &&
      complaint.userId !== req.user.id &&
      complaint.handlerName !== req.user.name &&
      complaint.handlerName !== req.user.id
    ) {
      return res.status(403).json({ message: 'Access denied' });
    }
    const message = {
      sender: req.user.role === 'agent' ? 'agent' : req.user.id,
      text,
      timestamp: new Date()
    };
    complaint.messages.push(message);
    await complaint.save();
    res.status(201).json({ message: 'Message sent', data: message });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

export default router;
