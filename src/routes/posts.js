const express = require('express');
const mongoose = require('mongoose');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Bookmark = require('../models/Bookmark');
const Notification = require('../models/Notification');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { extractHashtags } = require('../utils/hashtags');
const { saveUploadedImage, deleteStoredImage } = require('../utils/media');
const { serializePost } = require('../utils/serialize');
const { getFollowSets, getHiddenAuthorIds } = require('../utils/visibility');

const router = express.Router();

// GET /api/posts/popular
router.get('/popular', optionalAuth, async (req, res, next) => {
  try {
    const { followingSet, pendingSet } = await getFollowSets(req.user?._id);
    const hiddenIds = await getHiddenAuthorIds(req.user, followingSet);
    const query = hiddenIds.length ? { author: { $nin: hiddenIds } } : {};

    const posts = await Post.find(query)
      .sort({ likesCount: -1, commentsCount: -1, createdAt: -1 })
      .limit(4)
      .populate('author');

    res.json({
      posts: posts.map((p) => serializePost(p, req.user?._id, followingSet, pendingSet)),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/posts/trending-hashtags
router.get('/trending-hashtags', async (_req, res, next) => {
  try {
    const tags = await Post.aggregate([
      { $unwind: '$hashtags' },
      { $group: { _id: '$hashtags', count: { $sum: 1 }, totalLikes: { $sum: '$likesCount' } } },
      { $sort: { count: -1, totalLikes: -1 } },
      { $limit: 8 },
      { $project: { _id: 0, tag: '$_id', count: 1, totalLikes: 1 } },
    ]);
    res.json({ hashtags: tags });
  } catch (err) {
    next(err);
  }
});

// GET /api/posts
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(25, Math.max(1, parseInt(req.query.limit, 10) || 6));
    const filter = String(req.query.filter || 'all');
    const hashtag = String(req.query.hashtag || '').trim().toLowerCase().replace(/^#/, '');
    const authorId = String(req.query.authorId || '').trim();
    const q = String(req.query.q || '').trim();

    const { followingSet, pendingSet } = await getFollowSets(req.user?._id);
    const hiddenIds = await getHiddenAuthorIds(req.user, followingSet);
    const hiddenSet = new Set(hiddenIds.map((id) => id.toString()));

    const query = {};

    if (hashtag) {
      query.hashtags = hashtag;
    }

    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { caption: { $regex: escaped, $options: 'i' } },
        { hashtags: { $regex: escaped, $options: 'i' } },
      ];
    }

    if (filter === 'bookmarks') {
      if (!req.user) {
        return res.status(401).json({ error: 'Please sign in to view your bookmarks.' });
      }
      query.bookmarks = req.user._id;
      if (hiddenIds.length) {
        query.author = { $nin: hiddenIds };
      }
    } else if (authorId && mongoose.Types.ObjectId.isValid(authorId)) {
      if (hiddenSet.has(authorId)) {
        return res.json({
          posts: [],
          pagination: { page, limit, total: 0, hasMore: false },
        });
      }
      query.author = authorId;
    } else if (filter === 'following' && req.user) {
      const allowedIds = Array.from(followingSet)
        .filter((id) => !hiddenSet.has(id))
        .map((id) => new mongoose.Types.ObjectId(id));
      allowedIds.push(req.user._id);
      query.author = { $in: allowedIds };
    } else if (hiddenIds.length) {
      query.author = { $nin: hiddenIds };
    }

    let sortObj = { createdAt: -1 };
    if (filter === 'explore') {
      sortObj = { likesCount: -1, createdAt: -1 };
    }

    const total = await Post.countDocuments(query);
    const posts = await Post.find(query)
      .sort(sortObj)
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('author');

    res.json({
      posts: posts.map((p) => serializePost(p, req.user?._id, followingSet, pendingSet)),
      pagination: {
        page,
        limit,
        total,
        hasMore: page * limit < total,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/posts/:id
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const post = await Post.findById(req.params.id).populate('author');
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const { followingSet, pendingSet } = await getFollowSets(req.user?._id);
    const hiddenIds = await getHiddenAuthorIds(req.user, followingSet);
    const hiddenSet = new Set(hiddenIds.map((id) => id.toString()));
    if (post.author && hiddenSet.has(post.author._id.toString())) {
      return res.status(403).json({ error: 'This post belongs to a private or unavailable account.' });
    }

    res.json({ post: serializePost(post, req.user?._id, followingSet, pendingSet) });
  } catch (err) {
    next(err);
  }
});

// POST /api/posts
router.post('/', requireAuth, upload.single('image'), async (req, res, next) => {
  try {
    const caption = String(req.body?.caption || '').trim();
    const location = String(req.body?.location || '').trim().slice(0, 80);

    let image = '';
    let imagePublicId = '';
    if (req.file) {
      const uploaded = await saveUploadedImage(req.file, 'connectly/posts');
      image = uploaded.url;
      imagePublicId = uploaded.publicId;
    }

    if (!caption && !image) {
      return res.status(400).json({ error: 'Please write a caption or attach an image to publish.' });
    }

    if (caption.length > 1000) {
      return res.status(400).json({ error: 'Caption cannot exceed 1000 characters.' });
    }

    const hashtags = extractHashtags(caption);

    const created = await Post.create({
      author: req.user._id,
      caption,
      image,
      imagePublicId,
      location,
      hashtags,
    });

    await created.populate('author');
    res.status(201).json({
      post: serializePost(created, req.user._id, new Set(), new Set()),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/posts/:id
router.put('/:id', requireAuth, upload.single('image'), async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    if (!post.author.equals(req.user._id)) {
      return res.status(403).json({ error: 'You can only edit your own posts.' });
    }

    const caption = req.body?.caption !== undefined ? String(req.body.caption).trim() : post.caption;
    let image = post.image;
    let imagePublicId = post.imagePublicId || '';

    if (req.body?.removeImage === 'true') {
      await deleteStoredImage(post.image, post.imagePublicId);
      image = '';
      imagePublicId = '';
    }
    if (req.file) {
      const uploaded = await saveUploadedImage(req.file, 'connectly/posts');
      await deleteStoredImage(post.image, post.imagePublicId);
      image = uploaded.url;
      imagePublicId = uploaded.publicId;
    }

    if (!caption && !image) {
      return res.status(400).json({ error: 'A post must contain either a caption or an image.' });
    }
    if (caption.length > 1000) {
      return res.status(400).json({ error: 'Caption cannot exceed 1000 characters.' });
    }

    post.caption = caption;
    post.image = image;
    post.imagePublicId = imagePublicId;
    if (req.body?.location !== undefined) {
      post.location = String(req.body.location).trim().slice(0, 80);
    }
    post.hashtags = extractHashtags(caption);
    await post.save();
    await post.populate('author');

    res.json({
      post: serializePost(post, req.user._id, new Set(), new Set()),
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/posts/:id
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    if (!post.author.equals(req.user._id)) {
      return res.status(403).json({ error: 'You can only delete your own posts.' });
    }

    await deleteStoredImage(post.image, post.imagePublicId);

    await Promise.all([
      Post.deleteOne({ _id: post._id }),
      Comment.deleteMany({ post: post._id }),
      Bookmark.deleteMany({ post: post._id }),
      Notification.deleteMany({ post: post._id }),
    ]);

    res.json({ ok: true, id: post._id.toString() });
  } catch (err) {
    next(err);
  }
});

// POST /api/posts/:id/like
router.post('/:id/like', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const uid = req.user._id;
    const alreadyLiked = post.likes.some((id) => id.equals(uid));

    let updated;
    if (alreadyLiked) {
      updated = await Post.findByIdAndUpdate(
        post._id,
        { $pull: { likes: uid } },
        { new: true }
      );
    } else {
      updated = await Post.findByIdAndUpdate(
        post._id,
        { $addToSet: { likes: uid } },
        { new: true }
      );
      if (!post.author.equals(uid)) {
        await Notification.create({
          recipient: post.author,
          sender: uid,
          type: 'like',
          post: post._id,
          previewText: (post.caption || 'your photo post').slice(0, 80),
        });
      }
    }

    const exactCount = updated.likes.length;
    if (updated.likesCount !== exactCount) {
      updated.likesCount = exactCount;
      await updated.save();
    }

    res.json({
      isLiked: !alreadyLiked,
      likesCount: exactCount,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/posts/:id/bookmark
router.post('/:id/bookmark', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const uid = req.user._id;
    const alreadySaved = post.bookmarks.some((id) => id.equals(uid));

    if (alreadySaved) {
      await Promise.all([
        Post.findByIdAndUpdate(post._id, { $pull: { bookmarks: uid } }),
        Bookmark.deleteOne({ user: uid, post: post._id }),
      ]);
    } else {
      await Promise.all([
        Post.findByIdAndUpdate(post._id, { $addToSet: { bookmarks: uid } }),
        Bookmark.updateOne(
          { user: uid, post: post._id },
          { $setOnInsert: { user: uid, post: post._id } },
          { upsert: true }
        ),
      ]);
    }

    res.json({ isBookmarked: !alreadySaved });
  } catch (err) {
    next(err);
  }
});

// POST /api/posts/:id/report
router.post('/:id/report', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    await Post.findByIdAndUpdate(post._id, { $addToSet: { reports: req.user._id } });
    res.json({ ok: true, message: 'Post reported for editorial review. Thank you.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
