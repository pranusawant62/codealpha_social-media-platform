# Connectly — Modern Social Media Platform

**Tagline:** *Connect. Share. Belong.*

Connectly is a full-stack social networking web application built with **HTML5, CSS3, Vanilla JavaScript (ES Modules), Node.js, Express.js, MongoDB, and Mongoose**.

## Key Features

- **Editorial Brand & Visual System**: Warm Ivory (`#F8F6F2`), Secondary Ivory (`#F1EEEA`), White Cards (`#FFFFFF`), Dusty Rose (`#D8A6A0`), Muted Plum (`#A77C85`), Charcoal (`#292629`), Sage Success (`#738777`), plus adaptive **System / Light / Dark** modes.
- **Authentication & Security**:
  - Dedicated Login, Sign Up (with live username availability check, password strength indicator, avatar upload preview), and Forgot Password screens.
  - `bcryptjs` password hashing, JWT authentication with both HTTP-only cookie (`connectly_token`) and `Authorization: Bearer` header support, `express-rate-limit` on `/api/auth` and `/api`, configurable CORS (`CORS_ORIGIN`).
- **Home Feed, Explore & Posts**:
  - Chronological and Following feeds, dedicated Explore discovery grid with search & trending hashtag filters, Bookmarks view.
  - Create/edit/delete posts, drag-and-drop photo upload & preview, double-click heart burst, likes, comments (add/delete own), bookmarks (persisted in `Bookmark` + `Post`), Web Share API, report posts.
- **24-Hour Stories**:
  - Upload photo stories with optional text overlay (`POST /api/stories`), 24-hour expiration, real view tracking (`POST /api/stories/:id/view`), delete own stories, auto-advancing story viewer.
- **Real Direct Messaging**:
  - User-to-user conversations (`Conversation` & `Message` models), unread counters, New Chat creator picker, message timestamps, read receipts.
- **Profiles, Privacy & Safety**:
  - Profile avatar & cover image uploads, website URL, followers/following lists, **Private Account** toggle with follow requests (`pending` -> Accept / Decline), **Block / Unblock** accounts, **Report** accounts and posts.
- **Notifications**:
  - Database-backed notifications for likes, comments, follows, follow requests, and accepted follow requests, with unread badges, mark read, mark all read, and delete notification.
- **Persistent Media Storage**:
  - Supports **Cloudinary** in production via environment variables (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) and automatically falls back to local `uploads/` disk storage in development, cleaning up old images on update/delete.

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your values:

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No (default `5000`) | HTTP server port |
| `NODE_ENV` | Recommended | `development` or `production` |
| `MONGODB_URI` | **Yes** | MongoDB connection string (`mongodb://127.0.0.1:27017/connectly` locally, or MongoDB Atlas SRV URI in production) |
| `JWT_SECRET` | **Yes** | Long random secret key used to sign JWT tokens |
| `JWT_EXPIRES_IN` | No (default `7d`) | JWT token lifetime |
| `CORS_ORIGIN` | Production | Comma-separated allowed origins (leave empty in same-origin setup) |
| `CLOUDINARY_CLOUD_NAME` | Production | Cloudinary cloud name for persistent media storage |
| `CLOUDINARY_API_KEY` | Production | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Production | Cloudinary API secret |
| `AUTO_SEED` | No (default `true`) | Set to `false` in production if you do not want automatic demo data seeding on empty DB boot |

---

## Running Locally

1. Ensure MongoDB is running locally (`mongodb://127.0.0.1:27017`), or set `MONGODB_URI` in `.env` to a hosted MongoDB Atlas cluster.
2. Create `.env` from `.env.example`:
   ```bash
   cp .env.example .env
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Seed initial demonstration creators, posts, stories, and conversations (optional; also runs automatically on first boot if DB is empty and `AUTO_SEED` is not `false`):
   ```bash
   npm run seed
   ```
5. Start the server:
   ```bash
   npm start
   ```
6. Open `http://localhost:5000` in your browser.
   - **Demo creator login** (labeled *Demo Creator* in UI): `aria@connectly.app` / `Password123!`
   - Or click **Sign up** to register your own real account.

---

## Public Deployment Instructions (Render / Railway + MongoDB Atlas + Cloudinary)

Because Connectly is a full-stack Express + static frontend application serving both API routes and `public/` from one server, it deploys cleanly as a single **Node.js Web Service** (e.g., on Render, Railway, or Fly.io):

1. **Create a Persistent MongoDB Database (MongoDB Atlas)**:
   - Create a free cluster on MongoDB Atlas, create a database user, allow network access from your host (or `0.0.0.0/0` for cloud hosts with dynamic IPs), and copy the `mongodb+srv://...` connection string.
2. **Create a Cloudinary Account for Persistent Image Storage**:
   - Ephemeral cloud containers wipe local `uploads/` files on restart/redeploy. Sign up for a free Cloudinary account and copy your `Cloud Name`, `API Key`, and `API Secret`.
3. **Push Repository to GitHub**:
   - Ensure `.env` and `uploads/*` remain ignored (`.gitignore` already excludes them).
4. **Deploy Web Service (Render or Railway)**:
   - Connect your GitHub repository.
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
   - Configure environment variables:
     - `NODE_ENV=production`
     - `MONGODB_URI=<your-mongodb-atlas-uri>`
     - `JWT_SECRET=<strong-64-char-random-secret>`
     - `CLOUDINARY_CLOUD_NAME=<your-cloud-name>`
     - `CLOUDINARY_API_KEY=<your-api-key>`
     - `CLOUDINARY_API_SECRET=<your-api-secret>`
     - `AUTO_SEED=false` *(recommended once live, or leave `true` on initial launch if you want sample creators available)*
5. **Verify Live Deployment**:
   - Visit `https://<your-app-domain>/api/health` and confirm `"ok": true` and `"mediaStorage": "cloudinary"`.
   - Register a new user, upload a profile photo and post image, refresh the page, and confirm persistence across reloads.
