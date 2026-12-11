const express = require('express');
const mongoose = require('mongoose');
const Comment = require('../models/Comment');
const Post = require('../models/Post');
const Notification = require('../models/Notification');
const { requireAuth } = require('../middleware/auth');
const { serializeComment } = require('../utils/serialize');

const router = express.Router();

// GET /api/posts/:postId/comments
router.get('/posts/:postId/comments', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.postId)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const comments = await Comment.find({ post: req.params.postId })
      .sort({ createdAt: 1 })
      .populate('author');

    res.json({
      comments: comments.filter((c) => c.author).map(serializeComment),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/posts/:postId/comments
router.post('/posts/:postId/comments', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.postId)) {
      return res.status(404).json({ error: 'Post not found.' });
    }
    const post = await Post.findById(req.params.postId);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Comment cannot be empty.' });
    }
    if (text.length > 500) {
      return res.status(400).json({ error: 'Comment cannot exceed 500 characters.' });
    }

    const comment = await Comment.create({
      post: post._id,
      author: req.user._id,
      text,
    });
    await comment.populate('author');

    const updatedPost = await Post.findByIdAndUpdate(
      post._id,
      { $inc: { commentsCount: 1 } },
      { new: true }
    );

    if (!post.author.equals(req.user._id)) {
      await Notification.create({
        recipient: post.author,
        sender: req.user._id,
        type: 'comment',
        post: post._id,
        previewText: text.slice(0, 100),
      });
    }

    res.status(201).json({
      comment: serializeComment(comment),
      commentsCount: updatedPost?.commentsCount ?? 1,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/comments/:id
router.delete('/comments/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Comment not found.' });
    }
    const comment = await Comment.findById(req.params.id);
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found.' });
    }

    const post = await Post.findById(comment.post);
    const isCommentOwner = comment.author.equals(req.user._id);
    const isPostOwner = post && post.author.equals(req.user._id);

    if (!isCommentOwner && !isPostOwner) {
      return res.status(403).json({ error: 'You can only delete your own comments.' });
    }

    await Comment.deleteOne({ _id: comment._id });
    const count = await Comment.countDocuments({ post: comment.post });
    await Post.findByIdAndUpdate(comment.post, { commentsCount: count });

    res.json({
      ok: true,
      id: comment._id.toString(),
      postId: comment.post.toString(),
      commentsCount: count,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
