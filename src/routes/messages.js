const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const { requireAuth } = require('../middleware/auth');
const { serializeUserSummary } = require('../utils/serialize');
const { getFollowSets, getBlockedContext } = require('../utils/visibility');

const router = express.Router();

function makeParticipantKey(idA, idB) {
  return [idA.toString(), idB.toString()].sort().join(':');
}

function serializeMessage(msgDoc, currentUserId) {
  const uid = currentUserId.toString();
  const senderId = msgDoc.sender?._id ? msgDoc.sender._id.toString() : String(msgDoc.sender || '');
  return {
    id: msgDoc._id.toString(),
    conversationId: msgDoc.conversation.toString(),
    senderId,
    isMine: senderId === uid,
    text: msgDoc.text,
    createdAt: msgDoc.createdAt,
  };
}

// GET /api/messages/conversations
router.get('/conversations', requireAuth, async (req, res, next) => {
  try {
    const [{ followingSet, pendingSet }, { excludedSet }] = await Promise.all([
      getFollowSets(req.user._id),
      getBlockedContext(req.user),
    ]);

    const conversations = await Conversation.find({ participants: req.user._id })
      .sort({ lastMessageAt: -1 })
      .populate('participants');

    const visibleConversations = conversations.filter((conv) => {
      const other = conv.participants.find((p) => !p._id.equals(req.user._id));
      return other && !excludedSet.has(other._id.toString());
    });

    const convIds = visibleConversations.map((c) => c._id);
    const unreadRows = await Message.aggregate([
      {
        $match: {
          conversation: { $in: convIds },
          sender: { $ne: req.user._id },
          readBy: { $ne: req.user._id },
        },
      },
      { $group: { _id: '$conversation', count: { $sum: 1 } } },
    ]);
    const unreadMap = new Map(unreadRows.map((r) => [r._id.toString(), r.count]));

    let totalUnread = 0;
    const serialized = visibleConversations.map((conv) => {
      const other = conv.participants.find((p) => !p._id.equals(req.user._id));
      const unreadCount = unreadMap.get(conv._id.toString()) || 0;
      totalUnread += unreadCount;
      return {
        id: conv._id.toString(),
        participant: serializeUserSummary(other, followingSet, pendingSet),
        lastMessageText: conv.lastMessageText || '',
        lastMessageIsMine: conv.lastMessageSender ? conv.lastMessageSender.equals(req.user._id) : false,
        lastMessageAt: conv.lastMessageAt,
        unreadCount,
      };
    });

    res.json({ conversations: serialized, totalUnread });
  } catch (err) {
    next(err);
  }
});

// POST /api/messages/conversations
router.post('/conversations', requireAuth, async (req, res, next) => {
  try {
    const { recipientId, text } = req.body || {};
    if (!recipientId || !mongoose.Types.ObjectId.isValid(recipientId)) {
      return res.status(400).json({ error: 'Valid recipient user ID is required.' });
    }
    if (String(recipientId) === req.user._id.toString()) {
      return res.status(400).json({ error: 'You cannot start a direct chat with yourself.' });
    }

    const recipient = await User.findById(recipientId);
    if (!recipient) {
      return res.status(404).json({ error: 'Recipient account not found.' });
    }

    const { excludedSet } = await getBlockedContext(req.user);
    if (excludedSet.has(recipient._id.toString())) {
      return res.status(403).json({ error: 'Cannot message this user due to block settings.' });
    }

    const key = makeParticipantKey(req.user._id, recipient._id);
    let conversation = await Conversation.findOne({ participantKey: key });
    if (!conversation) {
      conversation = await Conversation.create({
        participants: [req.user._id, recipient._id],
        participantKey: key,
      });
    }

    const cleanText = String(text || '').trim();
    if (cleanText) {
      if (cleanText.length > 1500) {
        return res.status(400).json({ error: 'Message cannot exceed 1500 characters.' });
      }
      await Message.create({
        conversation: conversation._id,
        sender: req.user._id,
        text: cleanText,
        readBy: [req.user._id],
      });
      conversation.lastMessageText = cleanText;
      conversation.lastMessageSender = req.user._id;
      conversation.lastMessageAt = new Date();
      await conversation.save();
    }

    const { followingSet, pendingSet } = await getFollowSets(req.user._id);
    res.status(201).json({
      conversation: {
        id: conversation._id.toString(),
        participant: serializeUserSummary(recipient, followingSet, pendingSet),
        lastMessageText: conversation.lastMessageText || '',
        lastMessageIsMine: true,
        lastMessageAt: conversation.lastMessageAt,
        unreadCount: 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/messages/conversations/:id
router.get('/conversations/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      participants: req.user._id,
    }).populate('participants');

    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const other = conversation.participants.find((p) => !p._id.equals(req.user._id));
    await Message.updateMany(
      {
        conversation: conversation._id,
        sender: { $ne: req.user._id },
        readBy: { $ne: req.user._id },
      },
      { $addToSet: { readBy: req.user._id } }
    );

    const [messages, { followingSet, pendingSet }] = await Promise.all([
      Message.find({ conversation: conversation._id }).sort({ createdAt: 1 }).limit(120),
      getFollowSets(req.user._id),
    ]);

    res.json({
      conversation: {
        id: conversation._id.toString(),
        participant: serializeUserSummary(other, followingSet, pendingSet),
        lastMessageText: conversation.lastMessageText || '',
        lastMessageAt: conversation.lastMessageAt,
      },
      messages: messages.map((m) => serializeMessage(m, req.user._id)),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/messages/conversations/:id
router.post('/conversations/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      participants: req.user._id,
    });
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const otherId = conversation.participants.find((id) => !id.equals(req.user._id));
    const { excludedSet } = await getBlockedContext(req.user);
    if (otherId && excludedSet.has(otherId.toString())) {
      return res.status(403).json({ error: 'Cannot send messages to this account due to block settings.' });
    }

    const cleanText = String(req.body?.text || '').trim();
    if (!cleanText) {
      return res.status(400).json({ error: 'Message text cannot be empty.' });
    }
    if (cleanText.length > 1500) {
      return res.status(400).json({ error: 'Message cannot exceed 1500 characters.' });
    }

    const created = await Message.create({
      conversation: conversation._id,
      sender: req.user._id,
      text: cleanText,
      readBy: [req.user._id],
    });

    conversation.lastMessageText = cleanText;
    conversation.lastMessageSender = req.user._id;
    conversation.lastMessageAt = created.createdAt;
    await conversation.save();

    res.status(201).json({
      message: serializeMessage(created, req.user._id),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
