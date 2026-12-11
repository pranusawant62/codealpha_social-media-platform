const express = require('express');
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { requireAuth } = require('../middleware/auth');
const { serializeUserSummary } = require('../utils/serialize');

const router = express.Router();

// GET /api/notifications
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const notifications = await Notification.find({ recipient: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30)
      .populate('sender')
      .populate('post', 'caption image');

    const unreadCount = await Notification.countDocuments({
      recipient: req.user._id,
      read: false,
    });

    res.json({
      unreadCount,
      notifications: notifications
        .filter((n) => n.sender)
        .map((n) => ({
          id: n._id.toString(),
          type: n.type,
          read: n.read,
          previewText: n.previewText || '',
          createdAt: n.createdAt,
          sender: serializeUserSummary(n.sender),
          post: n.post
            ? {
                id: n.post._id.toString(),
                caption: n.post.caption || '',
                image: n.post.image || '',
              }
            : null,
        })),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/notifications/read-all
router.put('/read-all', requireAuth, async (req, res, next) => {
  try {
    await Notification.updateMany({ recipient: req.user._id, read: false }, { read: true });
    res.json({ ok: true, unreadCount: 0 });
  } catch (err) {
    next(err);
  }
});

// PUT /api/notifications/:id/read
router.put('/:id/read', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id },
      { read: true }
    );
    const unreadCount = await Notification.countDocuments({
      recipient: req.user._id,
      read: false,
    });
    res.json({ ok: true, unreadCount });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/notifications/:id
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    await Notification.findOneAndDelete({
      _id: req.params.id,
      recipient: req.user._id,
    });
    const unreadCount = await Notification.countDocuments({
      recipient: req.user._id,
      read: false,
    });
    res.json({ ok: true, unreadCount });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
