const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Follow = require('../models/Follow');
const Post = require('../models/Post');
const Notification = require('../models/Notification');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { saveUploadedImage, deleteStoredImage } = require('../utils/media');
const { serializeUserSummary, serializePost } = require('../utils/serialize');
const { getFollowSets, getBlockedContext } = require('../utils/visibility');

const router = express.Router();

async function resolveUserParam(idOrUsername) {
  if (mongoose.Types.ObjectId.isValid(idOrUsername)) {
    const byId = await User.findById(idOrUsername);
    if (byId) return byId;
  }
  return User.findOne({ username: String(idOrUsername).toLowerCase().replace(/^@/, '') });
}

async function recalculateFollowCounts(userIds) {
  await Promise.all(
    userIds.map(async (uid) => {
      const [followersCount, followingCount] = await Promise.all([
        Follow.countDocuments({ following: uid, status: 'accepted' }),
        Follow.countDocuments({ follower: uid, status: 'accepted' }),
      ]);
      await User.findByIdAndUpdate(uid, { followersCount, followingCount });
    })
  );
}

// GET /api/users/search?q=
router.get('/search', optionalAuth, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const [{ followingSet, pendingSet }, { excludedIds }] = await Promise.all([
      getFollowSets(req.user?._id),
      getBlockedContext(req.user),
    ]);

    const filter = {};
    if (excludedIds.length) {
      filter._id = { $nin: excludedIds };
    }
    if (q) {
      const safeRegex = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { username: { $regex: safeRegex, $options: 'i' } },
        { fullName: { $regex: safeRegex, $options: 'i' } },
        { roleBadge: { $regex: safeRegex, $options: 'i' } },
      ];
    }

    const users = await User.find(filter)
      .sort({ followersCount: -1, createdAt: -1 })
      .limit(20);

    res.json({
      users: users.map((u) => serializeUserSummary(u, followingSet, pendingSet)),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/users/suggestions
router.get('/suggestions', optionalAuth, async (req, res, next) => {
  try {
    const [{ followingSet, pendingSet }, { excludedIds }] = await Promise.all([
      getFollowSets(req.user?._id),
      getBlockedContext(req.user),
    ]);
    const excludeSet = new Set([
      ...followingSet,
      ...pendingSet,
      ...excludedIds.map((id) => id.toString()),
    ]);
    if (req.user?._id) excludeSet.add(req.user._id.toString());

    const users = await User.find({
      _id: { $nin: Array.from(excludeSet).map((id) => new mongoose.Types.ObjectId(id)) },
    })
      .sort({ followersCount: -1, createdAt: -1 })
      .limit(6);

    res.json({
      users: users.map((u) => serializeUserSummary(u, followingSet, pendingSet)),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/users/me/blocked
router.get('/me/blocked', requireAuth, async (req, res, next) => {
  try {
    const me = await User.findById(req.user._id).populate('blockedUsers');
    const blocked = (me?.blockedUsers || []).map((u) => serializeUserSummary(u));
    res.json({ users: blocked });
  } catch (err) {
    next(err);
  }
});

// GET /api/users/me/follow-requests
router.get('/me/follow-requests', requireAuth, async (req, res, next) => {
  try {
    const [{ followingSet, pendingSet }, requests] = await Promise.all([
      getFollowSets(req.user._id),
      Follow.find({ following: req.user._id, status: 'pending' })
        .sort({ createdAt: -1 })
        .populate('follower'),
    ]);

    res.json({
      requests: requests
        .filter((r) => r.follower)
        .map((r) => ({
          id: r._id.toString(),
          user: serializeUserSummary(r.follower, followingSet, pendingSet),
          createdAt: r.createdAt,
        })),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/me
router.put(
  '/me',
  requireAuth,
  upload.fields([
    { name: 'avatar', maxCount: 1 },
    { name: 'coverImage', maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      const { fullName, bio, location, roleBadge, username, website, isPrivate } = req.body || {};
      const updates = {};

      if (fullName !== undefined) {
        const cleanName = String(fullName).trim();
        if (cleanName.length < 2 || cleanName.length > 60) {
          return res.status(400).json({ error: 'Full name must be between 2 and 60 characters.' });
        }
        updates.fullName = cleanName;
      }

      if (username !== undefined) {
        const cleanUsername = String(username).trim().toLowerCase().replace(/^@/, '');
        if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
          return res.status(400).json({
            error: 'Username must be 3–24 characters using lowercase letters, numbers, or underscores.',
          });
        }
        if (cleanUsername !== req.user.username) {
          const taken = await User.findOne({ username: cleanUsername, _id: { $ne: req.user._id } });
          if (taken) {
            return res.status(409).json({ error: 'That username is already taken.' });
          }
          updates.username = cleanUsername;
        }
      }

      if (bio !== undefined) {
        const cleanBio = String(bio).trim();
        if (cleanBio.length > 200) {
          return res.status(400).json({ error: 'Bio cannot exceed 200 characters.' });
        }
        updates.bio = cleanBio;
      }

      if (location !== undefined) {
        updates.location = String(location).trim().slice(0, 60);
      }

      if (website !== undefined) {
        const cleanSite = String(website).trim().slice(0, 120);
        if (cleanSite && !/^https?:\/\//i.test(cleanSite)) {
          return res.status(400).json({ error: 'Website URL must start with http:// or https://.' });
        }
        updates.website = cleanSite;
      }

      if (roleBadge !== undefined) {
        updates.roleBadge = String(roleBadge).trim().slice(0, 30) || 'Creator';
      }

      if (isPrivate !== undefined) {
        updates.isPrivate = isPrivate === true || isPrivate === 'true' || isPrivate === 'on';
      }

      const files = req.files || {};
      const avatarFile = Array.isArray(files.avatar) ? files.avatar[0] : req.file;
      const coverFile = Array.isArray(files.coverImage) ? files.coverImage[0] : null;

      if (avatarFile) {
        const uploadedAvatar = await saveUploadedImage(avatarFile, 'connectly/avatars');
        updates.avatar = uploadedAvatar.url;
        updates.avatarPublicId = uploadedAvatar.publicId;
        await deleteStoredImage(req.user.avatar, req.user.avatarPublicId);
      }

      if (coverFile) {
        const uploadedCover = await saveUploadedImage(coverFile, 'connectly/covers');
        updates.coverImage = uploadedCover.url;
        updates.coverPublicId = uploadedCover.publicId;
        await deleteStoredImage(req.user.coverImage, req.user.coverPublicId);
      }

      const updated = await User.findByIdAndUpdate(req.user._id, updates, {
        new: true,
        runValidators: true,
      });

      res.json({ user: updated.toPublicProfile() });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/users/:id
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const target = await resolveUserParam(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'User profile not found.' });
    }

    const [{ followingSet, pendingSet }, { blockedByMeSet, blockedMeSet }] = await Promise.all([
      getFollowSets(req.user?._id),
      getBlockedContext(req.user),
    ]);

    const targetIdStr = target._id.toString();
    const isBlockedByMe = blockedByMeSet.has(targetIdStr);
    if (blockedMeSet.has(targetIdStr)) {
      return res.status(404).json({ error: 'User profile not found.' });
    }

    const isSelf = req.user?._id?.equals(target._id) || false;
    const isFollower = followingSet.has(targetIdStr);
    const isPrivateRestricted = Boolean(target.isPrivate && !isSelf && !isFollower);

    const postsCount = await Post.countDocuments({ author: target._id });
    const posts =
      isPrivateRestricted || isBlockedByMe
        ? []
        : await Post.find({ author: target._id })
            .sort({ createdAt: -1 })
            .limit(30)
            .populate('author');

    res.json({
      user: serializeUserSummary(target, followingSet, pendingSet),
      postsCount,
      isPrivateRestricted,
      isBlockedByMe,
      posts: posts.map((p) => serializePost(p, req.user?._id, followingSet, pendingSet)),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/users/:id/follow
router.post('/:id/follow', requireAuth, async (req, res, next) => {
  try {
    const target = await resolveUserParam(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (target._id.equals(req.user._id)) {
      return res.status(400).json({ error: 'You cannot follow your own account.' });
    }

    const { blockedByMeSet, blockedMeSet } = await getBlockedContext(req.user);
    const targetIdStr = target._id.toString();
    if (blockedByMeSet.has(targetIdStr) || blockedMeSet.has(targetIdStr)) {
      return res.status(403).json({ error: 'Unable to follow this user due to privacy or block settings.' });
    }

    const existing = await Follow.findOne({
      follower: req.user._id,
      following: target._id,
    });

    let followStatus = 'none';

    if (existing) {
      await Follow.deleteOne({ _id: existing._id });
      if (existing.status === 'pending') {
        await Notification.deleteMany({
          recipient: target._id,
          sender: req.user._id,
          type: 'follow_request',
        });
      }
      await recalculateFollowCounts([req.user._id, target._id]);
      followStatus = 'none';
    } else if (target.isPrivate) {
      await Follow.create({
        follower: req.user._id,
        following: target._id,
        status: 'pending',
      });
      await Notification.create({
        recipient: target._id,
        sender: req.user._id,
        type: 'follow_request',
      });
      followStatus = 'pending';
    } else {
      await Follow.create({
        follower: req.user._id,
        following: target._id,
        status: 'accepted',
      });
      await recalculateFollowCounts([req.user._id, target._id]);
      await Notification.create({
        recipient: target._id,
        sender: req.user._id,
        type: 'follow',
      });
      followStatus = 'accepted';
    }

    const [freshTarget, freshMe] = await Promise.all([
      User.findById(target._id),
      User.findById(req.user._id),
    ]);

    const isFollowing = followStatus === 'accepted';
    const isRequested = followStatus === 'pending';

    res.json({
      isFollowing,
      isRequested,
      followStatus,
      targetFollowersCount: Math.max(0, freshTarget?.followersCount ?? 0),
      currentFollowingCount: Math.max(0, freshMe?.followingCount ?? 0),
      targetUser: serializeUserSummary(
        freshTarget,
        isFollowing ? new Set([targetIdStr]) : new Set(),
        isRequested ? new Set([targetIdStr]) : new Set()
      ),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/users/:id/follow-request/accept
router.post('/:id/follow-request/accept', requireAuth, async (req, res, next) => {
  try {
    const requester = await resolveUserParam(req.params.id);
    if (!requester) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const pendingFollow = await Follow.findOne({
      follower: requester._id,
      following: req.user._id,
      status: 'pending',
    });

    if (!pendingFollow) {
      return res.status(404).json({ error: 'Follow request not found.' });
    }

    pendingFollow.status = 'accepted';
    await pendingFollow.save();

    await recalculateFollowCounts([requester._id, req.user._id]);

    await Notification.deleteMany({
      recipient: req.user._id,
      sender: requester._id,
      type: 'follow_request',
    });

    await Notification.create({
      recipient: requester._id,
      sender: req.user._id,
      type: 'follow_accepted',
    });

    const freshMe = await User.findById(req.user._id);
    res.json({
      ok: true,
      followersCount: freshMe?.followersCount ?? 0,
      message: `Approved @${requester.username}'s follow request.`,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/users/:id/follow-request/reject
router.post('/:id/follow-request/reject', requireAuth, async (req, res, next) => {
  try {
    const requester = await resolveUserParam(req.params.id);
    if (!requester) {
      return res.status(404).json({ error: 'User not found.' });
    }

    await Follow.deleteOne({
      follower: requester._id,
      following: req.user._id,
      status: 'pending',
    });

    await Notification.deleteMany({
      recipient: req.user._id,
      sender: requester._id,
      type: 'follow_request',
    });

    res.json({
      ok: true,
      message: `Declined @${requester.username}'s follow request.`,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/users/:id/block
router.post('/:id/block', requireAuth, async (req, res, next) => {
  try {
    const target = await resolveUserParam(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (target._id.equals(req.user._id)) {
      return res.status(400).json({ error: 'You cannot block your own account.' });
    }

    const me = await User.findById(req.user._id);
    const alreadyBlocked = (me.blockedUsers || []).some((id) => id.equals(target._id));

    if (alreadyBlocked) {
      me.blockedUsers = me.blockedUsers.filter((id) => !id.equals(target._id));
      await me.save();
      return res.json({ blocked: false, message: `Unblocked @${target.username}.` });
    }

    me.blockedUsers.push(target._id);
    await me.save();

    await Follow.deleteMany({
      $or: [
        { follower: req.user._id, following: target._id },
        { follower: target._id, following: req.user._id },
      ],
    });
    await recalculateFollowCounts([req.user._id, target._id]);

    res.json({ blocked: true, message: `Blocked @${target.username}.` });
  } catch (err) {
    next(err);
  }
});

// POST /api/users/:id/report
router.post('/:id/report', requireAuth, async (req, res, next) => {
  try {
    const target = await resolveUserParam(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target._id.equals(req.user._id)) {
      return res.status(400).json({ error: 'You cannot report your own account.' });
    }

    await User.findByIdAndUpdate(target._id, {
      $addToSet: { reports: req.user._id },
    });

    res.json({ ok: true, message: 'Thank you. Account report submitted for review.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/users/:id/followers
router.get('/:id/followers', optionalAuth, async (req, res, next) => {
  try {
    const target = await resolveUserParam(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const [{ followingSet, pendingSet }, { excludedIds }] = await Promise.all([
      getFollowSets(req.user?._id),
      getBlockedContext(req.user),
    ]);

    const isSelf = req.user?._id?.equals(target._id) || false;
    if (target.isPrivate && !isSelf && !followingSet.has(target._id.toString())) {
      return res.json({ users: [], isPrivateRestricted: true });
    }

    const excludedSet = new Set(excludedIds.map((id) => id.toString()));
    const rows = await Follow.find({ following: target._id, status: 'accepted' })
      .sort({ createdAt: -1 })
      .populate('follower');

    const users = rows
      .filter((r) => r.follower && !excludedSet.has(r.follower._id.toString()))
      .map((r) => serializeUserSummary(r.follower, followingSet, pendingSet));

    res.json({ users });
  } catch (err) {
    next(err);
  }
});

// GET /api/users/:id/following
router.get('/:id/following', optionalAuth, async (req, res, next) => {
  try {
    const target = await resolveUserParam(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const [{ followingSet, pendingSet }, { excludedIds }] = await Promise.all([
      getFollowSets(req.user?._id),
      getBlockedContext(req.user),
    ]);

    const isSelf = req.user?._id?.equals(target._id) || false;
    if (target.isPrivate && !isSelf && !followingSet.has(target._id.toString())) {
      return res.json({ users: [], isPrivateRestricted: true });
    }

    const excludedSet = new Set(excludedIds.map((id) => id.toString()));
    const rows = await Follow.find({ follower: target._id, status: 'accepted' })
      .sort({ createdAt: -1 })
      .populate('following');

    const users = rows
      .filter((r) => r.following && !excludedSet.has(r.following._id.toString()))
      .map((r) => serializeUserSummary(r.following, followingSet, pendingSet));

    res.json({ users });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
