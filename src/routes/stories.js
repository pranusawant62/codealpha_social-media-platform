const express = require('express');
const mongoose = require('mongoose');
const Story = require('../models/Story');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { saveUploadedImage, deleteStoredImage } = require('../utils/media');
const { serializeUserSummary } = require('../utils/serialize');
const { getFollowSets, getHiddenAuthorIds } = require('../utils/visibility');

const router = express.Router();

function serializeStoryItem(story, currentUserId = null) {
  const uid = currentUserId ? currentUserId.toString() : null;
  const viewedIds = Array.isArray(story.viewedBy) ? story.viewedBy.map((id) => id.toString()) : [];
  const authorId = story.author?._id ? story.author._id.toString() : String(story.author || '');
  return {
    id: story._id.toString(),
    image: story.image,
    textOverlay: story.textOverlay || '',
    viewsCount: viewedIds.length,
    isViewed: uid ? viewedIds.includes(uid) : false,
    isMine: uid ? authorId === uid : false,
    createdAt: story.createdAt,
    expiresAt: story.expiresAt,
  };
}

// GET /api/stories
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const { followingSet, pendingSet } = await getFollowSets(req.user?._id);
    const hiddenIds = await getHiddenAuthorIds(req.user, followingSet);

    const query = { expiresAt: { $gt: now } };
    if (hiddenIds.length) {
      query.author = { $nin: hiddenIds };
    }

    const activeStories = await Story.find(query)
      .sort({ createdAt: 1 })
      .populate('author');

    const groupMap = new Map();
    for (const story of activeStories) {
      if (!story.author) continue;
      const authorId = story.author._id.toString();
      if (!groupMap.has(authorId)) {
        groupMap.set(authorId, {
          user: serializeUserSummary(story.author, followingSet, pendingSet),
          stories: [],
          hasUnviewed: false,
          latestAt: story.createdAt,
        });
      }
      const group = groupMap.get(authorId);
      const serialized = serializeStoryItem(story, req.user?._id);
      if (!serialized.isViewed) {
        group.hasUnviewed = true;
      }
      if (new Date(story.createdAt) > new Date(group.latestAt)) {
        group.latestAt = story.createdAt;
      }
      group.stories.push(serialized);
    }

    const myId = req.user?._id?.toString();
    const storyGroups = Array.from(groupMap.values()).sort((a, b) => {
      if (myId) {
        if (a.user.id === myId) return -1;
        if (b.user.id === myId) return 1;
      }
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return new Date(b.latestAt) - new Date(a.latestAt);
    });

    res.json({ storyGroups });
  } catch (err) {
    next(err);
  }
});

// POST /api/stories
router.post('/', requireAuth, upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select an image for your story.' });
    }

    const textOverlay = String(req.body?.textOverlay || '').trim().slice(0, 200);
    const uploaded = await saveUploadedImage(req.file, 'connectly/stories');

    const created = await Story.create({
      author: req.user._id,
      image: uploaded.url,
      imagePublicId: uploaded.publicId,
      textOverlay,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    res.status(201).json({
      story: serializeStoryItem(created, req.user._id),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/stories/:id/view
router.post('/:id/view', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Story not found.' });
    }
    const updated = await Story.findByIdAndUpdate(
      req.params.id,
      { $addToSet: { viewedBy: req.user._id } },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ error: 'Story not found.' });
    }
    res.json({
      ok: true,
      viewsCount: updated.viewedBy.length,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/stories/:id
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Story not found.' });
    }
    const story = await Story.findById(req.params.id);
    if (!story) {
      return res.status(404).json({ error: 'Story not found.' });
    }
    if (!story.author.equals(req.user._id)) {
      return res.status(403).json({ error: 'You can only delete your own stories.' });
    }

    await deleteStoredImage(story.image, story.imagePublicId);
    await Story.deleteOne({ _id: story._id });

    res.json({ ok: true, id: story._id.toString() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
