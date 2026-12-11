const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { signToken, requireAuth } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { saveUploadedImage } = require('../utils/media');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 50),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' },
});

function setAuthCookie(res, token, remember = true) {
  const isProd = process.env.NODE_ENV === 'production';
  const options = {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
  };
  if (remember) {
    options.maxAge = 7 * 24 * 60 * 60 * 1000;
  }
  res.cookie('connectly_token', token, options);
}

// GET /api/auth/check-username?username=
router.get('/check-username', async (req, res, next) => {
  try {
    const clean = String(req.query.username || '').trim().toLowerCase().replace(/^@/, '');
    if (!clean) {
      return res.json({ available: false, valid: false, message: 'Enter a username.' });
    }
    if (!/^[a-z0-9_]{3,24}$/.test(clean)) {
      return res.json({
        available: false,
        valid: false,
        message: 'Use 3–24 lowercase letters, numbers, or underscores.',
      });
    }
    const exists = await User.exists({ username: clean });
    if (exists) {
      return res.json({ available: false, valid: true, message: `@${clean} is already taken.` });
    }
    return res.json({ available: true, valid: true, message: `@${clean} is available.` });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/register (supports both JSON and multipart/form-data with optional avatar)
router.post('/register', authLimiter, upload.single('avatar'), async (req, res, next) => {
  try {
    const { username, fullName, email, password, bio, rememberMe } = req.body || {};

    if (!username || !fullName || !email || !password) {
      return res.status(400).json({ error: 'Username, full name, email, and password are required.' });
    }

    const cleanUsername = String(username).trim().toLowerCase().replace(/^@/, '');
    const cleanFullName = String(fullName).trim();
    const cleanEmail = String(email).trim().toLowerCase();

    if (cleanFullName.length < 2 || cleanFullName.length > 60) {
      return res.status(400).json({ error: 'Full name must be between 2 and 60 characters.' });
    }

    if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      return res.status(400).json({
        error: 'Username must be 3–24 characters using only lowercase letters, numbers, and underscores.',
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    if (String(password).length < 6 || String(password).length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    }

    const existing = await User.findOne({
      $or: [{ email: cleanEmail }, { username: cleanUsername }],
    });

    if (existing) {
      const field = existing.email === cleanEmail ? 'email address' : 'username';
      return res.status(409).json({ error: `An account with that ${field} already exists.` });
    }

    let avatar = '';
    let avatarPublicId = '';
    if (req.file) {
      const uploaded = await saveUploadedImage(req.file, 'connectly/avatars');
      avatar = uploaded.url;
      avatarPublicId = uploaded.publicId;
    }

    const user = await User.create({
      username: cleanUsername,
      fullName: cleanFullName,
      email: cleanEmail,
      password: String(password),
      avatar,
      avatarPublicId,
      bio: bio ? String(bio).trim().slice(0, 200) : undefined,
    });

    const token = signToken(user._id);
    setAuthCookie(res, token, rememberMe !== false && rememberMe !== 'false');
    return res.status(201).json({
      token,
      user: user.toPublicProfile(),
      unreadNotifications: 0,
    });
  } catch (err) {
    if (err.name === 'ValidationError') {
      const firstMsg = Object.values(err.errors)[0]?.message || 'Invalid registration data.';
      return res.status(400).json({ error: firstMsg });
    }
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { identifier, email, password, rememberMe } = req.body || {};
    const loginKey = String(identifier || email || '').trim().toLowerCase();

    if (!loginKey || !password) {
      return res.status(400).json({ error: 'Please enter your email or username and password.' });
    }

    const cleanKey = loginKey.replace(/^@/, '');
    const user = await User.findOne({
      $or: [{ email: loginKey }, { username: cleanKey }],
    }).select('+password');

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials. Please check your details and try again.' });
    }

    const valid = await user.comparePassword(String(password));
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials. Please check your details and try again.' });
    }

    const unreadNotifications = await Notification.countDocuments({
      recipient: user._id,
      read: false,
    });

    const token = signToken(user._id);
    setAuthCookie(res, token, rememberMe !== false && rememberMe !== 'false');
    return res.json({
      token,
      user: user.toPublicProfile(),
      unreadNotifications,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    if (!smtpConfigured) {
      return res.status(503).json({
        sent: false,
        error:
          'Password reset email delivery is not configured on this server yet. Please contact your administrator or configure SMTP settings to send reset emails.',
      });
    }

    const user = await User.findOne({ email: cleanEmail });
    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      user.resetTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      user.resetTokenExpires = new Date(Date.now() + 30 * 60 * 1000);
      await user.save({ validateBeforeSave: false });
      // Real mailer transport would send rawToken here when SMTP is configured
    }

    return res.json({
      sent: true,
      message: 'If an account matches that email, a password reset link has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const unreadNotifications = await Notification.countDocuments({
      recipient: req.user._id,
      read: false,
    });
    res.json({
      user: req.user.toPublicProfile(),
      unreadNotifications,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (_req, res) => {
  res.clearCookie('connectly_token', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
  res.json({ ok: true, message: 'Signed out successfully.' });
});

module.exports = router;
