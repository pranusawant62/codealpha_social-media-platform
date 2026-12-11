require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { connectDB } = require('./src/config/db');
const { uploadsDir } = require('./src/middleware/upload');
const { isCloudinaryConfigured } = require('./src/utils/media');
const { ensureSeeded } = require('./src/utils/seed');

const authRoutes = require('./src/routes/auth');
const userRoutes = require('./src/routes/users');
const postRoutes = require('./src/routes/posts');
const commentRoutes = require('./src/routes/comments');
const notificationRoutes = require('./src/routes/notifications');
const storyRoutes = require('./src/routes/stories');
const messageRoutes = require('./src/routes/messages');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 5000;

app.set('trust proxy', 1);

const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length
      ? (origin, callback) => {
          if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
          }
          return callback(new Error('Origin not allowed by CORS policy.'));
        }
      : true,
    credentials: true,
  })
);

// Basic security & caching headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT_MAX || 400),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again.' },
});
app.use('/api', apiLimiter);

// Static assets & uploaded media
app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public')));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'connectly-api',
    environment: process.env.NODE_ENV || 'development',
    mediaStorage: isCloudinaryConfigured() ? 'cloudinary' : 'local',
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/posts', postRoutes);
app.use('/api', commentRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/stories', storyRoutes);
app.use('/api/messages', messageRoutes);

// 404 for unknown API routes
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// SPA fallback to index.html for non-API routes
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global error handler
app.use((err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Image file is too large. Maximum size is 5 MB.' });
  }
  if (err && err.message && err.message.includes('images are allowed')) {
    return res.status(400).json({ error: err.message });
  }
  console.error('[Connectly Error]', err);
  res.status(err.status || 500).json({
    error: err.message || 'An unexpected server error occurred.',
  });
});

async function start() {
  try {
    await connectDB();
    console.log('Connected to MongoDB successfully.');
    if (process.env.AUTO_SEED !== 'false') {
      await ensureSeeded();
    }
    app.listen(PORT, () => {
      console.log(`Connectly server running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start Connectly server:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  start();
}

module.exports = { app, start };
