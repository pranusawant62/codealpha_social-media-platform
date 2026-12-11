require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { connectDB } = require('../config/db');
const User = require('../models/User');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Follow = require('../models/Follow');
const Notification = require('../models/Notification');
const Story = require('../models/Story');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const Bookmark = require('../models/Bookmark');

const seedMediaDir = path.join(__dirname, '..', '..', 'public', 'assets', 'seed');

function buildAvatarSvg(initials, c1, c2) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="120" height="120" rx="60" fill="url(#g)"/>
  <circle cx="96" cy="24" r="18" fill="rgba(255,255,255,0.16)"/>
  <text x="60" y="70" text-anchor="middle" fill="#FFFFFF" font-family="Inter,system-ui,sans-serif" font-size="40" font-weight="700">${initials}</text>
</svg>`;
}

function buildPostArtwork() {
  return {
    'post-design-system.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <defs>
    <linearGradient id="bg1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F8F6F2"/>
      <stop offset="55%" stop-color="#F1EEEA"/>
      <stop offset="100%" stop-color="#EAE2DC"/>
    </linearGradient>
    <linearGradient id="card1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#D8A6A0"/>
      <stop offset="100%" stop-color="#A77C85"/>
    </linearGradient>
  </defs>
  <rect width="800" height="500" fill="url(#bg1)"/>
  <circle cx="690" cy="95" r="110" fill="#D8A6A0" opacity="0.18"/>
  <circle cx="110" cy="430" r="130" fill="#738777" opacity="0.14"/>
  <rect x="88" y="66" width="624" height="368" rx="26" fill="#FFFFFF" stroke="#E9E2DD" stroke-width="2"/>
  <rect x="122" y="102" width="230" height="296" rx="18" fill="url(#card1)"/>
  <circle cx="164" cy="144" r="18" fill="rgba(255,255,255,0.34)"/>
  <rect x="150" y="184" width="140" height="14" rx="7" fill="#FFFFFF" opacity="0.92"/>
  <rect x="150" y="210" width="102" height="10" rx="5" fill="#FFFFFF" opacity="0.72"/>
  <rect x="150" y="330" width="124" height="36" rx="18" fill="#292629"/>
  <rect x="382" y="102" width="296" height="136" rx="18" fill="#F8F6F2" stroke="#E9E2DD" stroke-width="2"/>
  <circle cx="426" cy="148" r="22" fill="#D8A6A0" opacity="0.28"/>
  <circle cx="426" cy="148" r="11" fill="#A77C85"/>
  <rect x="464" y="132" width="176" height="12" rx="6" fill="#292629" opacity="0.86"/>
  <rect x="464" y="156" width="132" height="10" rx="5" fill="#817779" opacity="0.6"/>
  <rect x="410" y="194" width="240" height="18" rx="9" fill="#EAE2DC"/>
  <rect x="410" y="194" width="168" height="18" rx="9" fill="#D8A6A0"/>
  <rect x="382" y="262" width="140" height="136" rx="18" fill="#F3F6F3" stroke="#D9E2DA" stroke-width="2"/>
  <circle cx="452" cy="316" r="28" fill="#738777" opacity="0.2"/>
  <path d="M440 316l8 8 16-18" fill="none" stroke="#738777" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="412" y="360" width="80" height="10" rx="5" fill="#738777" opacity="0.78"/>
  <rect x="538" y="262" width="140" height="136" rx="18" fill="#F8F6F2" stroke="#E9E2DD" stroke-width="2"/>
  <rect x="564" y="294" width="88" height="44" rx="12" fill="#A77C85" opacity="0.28"/>
  <rect x="564" y="352" width="74" height="10" rx="5" fill="#A77C85" opacity="0.72"/>
</svg>`,

    'post-studio-setup.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <defs>
    <linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#292629"/>
      <stop offset="65%" stop-color="#3B3337"/>
      <stop offset="100%" stop-color="#58474D"/>
    </linearGradient>
    <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#D8A6A0"/>
      <stop offset="100%" stop-color="#738777"/>
    </linearGradient>
  </defs>
  <rect width="800" height="500" fill="url(#bg2)"/>
  <circle cx="650" cy="110" r="140" fill="#D8A6A0" opacity="0.14"/>
  <circle cx="150" cy="90" r="95" fill="#738777" opacity="0.16"/>
  <rect x="175" y="76" width="450" height="270" rx="22" fill="#1F1C1F" stroke="#D8A6A0" stroke-opacity="0.38" stroke-width="3"/>
  <rect x="195" y="96" width="410" height="220" rx="12" fill="#2A2529"/>
  <rect x="215" y="116" width="160" height="180" rx="10" fill="url(#screen)" opacity="0.22"/>
  <rect x="232" y="136" width="126" height="12" rx="6" fill="#F8F6F2" opacity="0.9"/>
  <rect x="232" y="160" width="96" height="10" rx="5" fill="#D8A6A0"/>
  <rect x="232" y="182" width="112" height="10" rx="5" fill="#738777"/>
  <rect x="394" y="116" width="192" height="82" rx="10" fill="#373137"/>
  <rect x="412" y="136" width="120" height="10" rx="5" fill="#F8F6F2" opacity="0.82"/>
  <rect x="412" y="158" width="150" height="10" rx="5" fill="#D8A6A0" opacity="0.65"/>
  <rect x="394" y="212" width="192" height="84" rx="10" fill="#373137"/>
  <circle cx="436" cy="254" r="22" fill="#738777" opacity="0.88"/>
  <rect x="472" y="242" width="94" height="10" rx="5" fill="#F8F6F2" opacity="0.82"/>
  <rect x="472" y="260" width="66" height="8" rx="4" fill="#C5B8B8"/>
  <rect x="372" y="346" width="56" height="44" rx="6" fill="#3F373B"/>
  <rect x="320" y="388" width="160" height="14" rx="7" fill="#51474B"/>
  <rect x="90" y="402" width="620" height="24" rx="12" fill="rgba(248,246,242,0.1)"/>
</svg>`,

    'post-aurora-walk.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#5E464D"/>
      <stop offset="48%" stop-color="#A77C85"/>
      <stop offset="100%" stop-color="#F8F6F2"/>
    </linearGradient>
    <linearGradient id="hill1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#8A656E"/>
      <stop offset="100%" stop-color="#292629"/>
    </linearGradient>
  </defs>
  <rect width="800" height="500" fill="url(#sky)"/>
  <circle cx="585" cy="145" r="56" fill="#F8F6F2" opacity="0.92"/>
  <circle cx="585" cy="145" r="88" fill="#D8A6A0" opacity="0.3"/>
  <path d="M0 330 Q200 220 420 310 T800 270 L800 500 L0 500 Z" fill="#D8A6A0" opacity="0.48"/>
  <path d="M0 375 Q240 295 490 360 T800 330 L800 500 L0 500 Z" fill="url(#hill1)"/>
  <path d="M0 430 Q260 390 540 435 T800 410 L800 500 L0 500 Z" fill="#292629"/>
  <circle cx="150" cy="110" r="2.5" fill="#F8F6F2" opacity="0.8"/>
  <circle cx="240" cy="72" r="2" fill="#F8F6F2" opacity="0.7"/>
  <circle cx="340" cy="128" r="2" fill="#F8F6F2" opacity="0.7"/>
  <circle cx="460" cy="68" r="2.5" fill="#F8F6F2" opacity="0.8"/>
  <circle cx="690" cy="88" r="2" fill="#F8F6F2" opacity="0.65"/>
</svg>`,

    'post-weekend-matcha.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <defs>
    <linearGradient id="bg4" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F8F6F2"/>
      <stop offset="50%" stop-color="#F1EEEA"/>
      <stop offset="100%" stop-color="#EAE4DE"/>
    </linearGradient>
  </defs>
  <rect width="800" height="500" fill="url(#bg4)"/>
  <circle cx="400" cy="255" r="158" fill="#FFFFFF" stroke="#E9E2DD" stroke-width="3"/>
  <circle cx="400" cy="255" r="126" fill="#738777" opacity="0.16"/>
  <circle cx="400" cy="255" r="102" fill="#738777"/>
  <path d="M352 246 Q400 202 448 246 Q400 292 352 246 Z" fill="#F8F6F2" opacity="0.9"/>
  <circle cx="400" cy="246" r="16" fill="#738777"/>
  <rect x="530" y="232" width="76" height="44" rx="22" fill="#FFFFFF" stroke="#E9E2DD" stroke-width="3"/>
  <rect x="120" y="96" width="136" height="176" rx="18" fill="#FFFFFF" stroke="#E9E2DD" stroke-width="2"/>
  <rect x="142" y="124" width="92" height="10" rx="5" fill="#A77C85"/>
  <rect x="142" y="148" width="72" height="8" rx="4" fill="#D8A6A0"/>
  <rect x="142" y="170" width="84" height="8" rx="4" fill="#817779" opacity="0.45"/>
  <rect x="142" y="192" width="60" height="8" rx="4" fill="#817779" opacity="0.45"/>
</svg>`
  };
}

function writeSeedAssets() {
  fs.mkdirSync(seedMediaDir, { recursive: true });

  const avatars = {
    'avatar-aria.svg': buildAvatarSvg('AC', '#D8A6A0', '#A77C85'),
    'avatar-liam.svg': buildAvatarSvg('LM', '#738777', '#58695B'),
    'avatar-maya.svg': buildAvatarSvg('MP', '#A77C85', '#7C5760'),
    'avatar-devon.svg': buildAvatarSvg('DK', '#5C5356', '#292629'),
    'avatar-sofia.svg': buildAvatarSvg('SR', '#C4918B', '#8E666E'),
  };

  for (const [filename, svg] of Object.entries(avatars)) {
    fs.writeFileSync(path.join(seedMediaDir, filename), svg, 'utf8');
  }

  const postsArt = buildPostArtwork();
  for (const [filename, svg] of Object.entries(postsArt)) {
    fs.writeFileSync(path.join(seedMediaDir, filename), svg, 'utf8');
  }
}

async function seedDatabase({ forceReset = false } = {}) {
  writeSeedAssets();

  if (forceReset) {
    await Promise.all([
      User.deleteMany({}),
      Post.deleteMany({}),
      Comment.deleteMany({}),
      Follow.deleteMany({}),
      Notification.deleteMany({}),
      Story.deleteMany({}),
      Conversation.deleteMany({}),
      Message.deleteMany({}),
      Bookmark.deleteMany({}),
    ]);
  }

  const usersData = [
    {
      username: 'aria_chen',
      fullName: 'Aria Chen',
      email: 'aria@connectly.app',
      password: 'Password123!',
      bio: 'Product Designer crafting calm, editorial interfaces in warm ivory & rose. Building @Connectly.',
      avatar: '/assets/seed/avatar-aria.svg',
      website: 'https://connectly.app',
      roleBadge: 'Design Lead',
      verified: true,
      isDemo: true,
      location: 'San Francisco, CA',
    },
    {
      username: 'liam_mercer',
      fullName: 'Liam Mercer',
      email: 'liam@connectly.app',
      password: 'Password123!',
      bio: 'Full-stack engineer obsessed with web performance, clean APIs, and specialty espresso.',
      avatar: '/assets/seed/avatar-liam.svg',
      roleBadge: 'Staff Engineer',
      verified: true,
      isDemo: true,
      location: 'Austin, TX',
    },
    {
      username: 'maya_patel',
      fullName: 'Maya Patel',
      email: 'maya@connectly.app',
      password: 'Password123!',
      bio: 'Creative technologist & visual storyteller. Sharing color studies, motion, and weekend walks.',
      avatar: '/assets/seed/avatar-maya.svg',
      roleBadge: 'Creative Dir.',
      verified: true,
      isDemo: true,
      location: 'New York, NY',
    },
    {
      username: 'devon_k',
      fullName: 'Devon Kapoor',
      email: 'devon@connectly.app',
      password: 'Password123!',
      bio: 'Indie founder building thoughtful creator tools. Shipping in public every week.',
      avatar: '/assets/seed/avatar-devon.svg',
      roleBadge: 'Founder',
      isDemo: true,
      location: 'Seattle, WA',
    },
    {
      username: 'sofia_reyes',
      fullName: 'Sofia Reyes',
      email: 'sofia@connectly.app',
      password: 'Password123!',
      bio: 'Typography nerd, ceramicist on weekends, and community builder.',
      avatar: '/assets/seed/avatar-sofia.svg',
      roleBadge: 'Typographer',
      isDemo: true,
      location: 'Chicago, IL',
    },
  ];

  const createdUsers = [];
  for (const data of usersData) {
    const user = await User.create(data);
    createdUsers.push(user);
  }

  const [aria, liam, maya, devon, sofia] = createdUsers;

  // Create realistic follow graph
  const followPairs = [
    [aria, liam],
    [aria, maya],
    [aria, sofia],
    [liam, aria],
    [liam, devon],
    [maya, aria],
    [maya, sofia],
    [devon, aria],
    [devon, liam],
    [sofia, aria],
    [sofia, maya],
    [sofia, devon],
  ];

  for (const [follower, following] of followPairs) {
    await Follow.create({ follower: follower._id, following: following._id });
    await User.findByIdAndUpdate(follower._id, { $inc: { followingCount: 1 } });
    await User.findByIdAndUpdate(following._id, { $inc: { followersCount: 1 } });
  }

  const now = Date.now();
  const minsAgo = (m) => new Date(now - m * 60 * 1000);

  const postsData = [
    {
      author: aria._id,
      caption:
        'Refining our soft editorial surface hierarchy today. Subtle warm contrast, generous breathing room, and tactile micro-interactions make a feed feel calm instead of noisy. #designsystems #uiux #connectly',
      image: '/assets/seed/post-design-system.svg',
      location: 'San Francisco, CA',
      hashtags: ['designsystems', 'uiux', 'connectly'],
      likes: [liam._id, maya._id, devon._id, sofia._id],
      likesCount: 4,
      createdAt: minsAgo(24),
    },
    {
      author: liam._id,
      caption:
        'Late-evening deep work session: switched our API pagination to lean indexed queries and response times dropped under 12ms. Nothing beats a quiet desk and crisp metrics. #webdev #nodejs #buildinpublic',
      image: '/assets/seed/post-studio-setup.svg',
      location: 'Austin, TX',
      hashtags: ['webdev', 'nodejs', 'buildinpublic'],
      likes: [aria._id, devon._id, maya._id],
      likesCount: 3,
      createdAt: minsAgo(75),
    },
    {
      author: maya._id,
      caption:
        'Golden hour turning into deep violet over the skyline tonight. Always carry a sketchbook—the best palettes show up unannounced. #creativity #colorpalette #photography',
      image: '/assets/seed/post-aurora-walk.svg',
      location: 'Brooklyn, NY',
      hashtags: ['creativity', 'colorpalette', 'photography'],
      likes: [aria._id, sofia._id, liam._id, devon._id],
      likesCount: 4,
      createdAt: minsAgo(160),
    },
    {
      author: sofia._id,
      caption:
        'Sunday morning ritual: iced matcha, analog grid notebooks, and planning next month’s typography zine. What are you creating this week? #typography #creativity #slowliving',
      image: '/assets/seed/post-weekend-matcha.svg',
      hashtags: ['typography', 'creativity', 'slowliving'],
      likes: [aria._id, maya._id],
      likesCount: 2,
      createdAt: minsAgo(310),
    },
    {
      author: devon._id,
      caption:
        'Shipped three small improvements requested by our early community instead of chasing shiny distractions. Listen closely to your first 100 users—they already know the roadmap. #startups #buildinpublic #product',
      image: '',
      hashtags: ['startups', 'buildinpublic', 'product'],
      likes: [aria._id, liam._id, sofia._id],
      likesCount: 3,
      createdAt: minsAgo(480),
    },
    {
      author: aria._id,
      caption:
        'Quick tip for dark mode themes: pair cool slate surfaces with muted violet borders so elevated cards stay distinct without harsh white outlines. #uiux #designsystems #darkmode',
      image: '',
      hashtags: ['uiux', 'designsystems', 'darkmode'],
      likes: [liam._id, devon._id],
      likesCount: 2,
      createdAt: minsAgo(720),
    },
  ];

  const createdPosts = [];
  for (const p of postsData) {
    const post = await Post.create(p);
    createdPosts.push(post);
  }

  // Add realistic comments
  const commentRows = [
    {
      post: createdPosts[0]._id,
      author: liam._id,
      text: 'The mint accent against the soft lavender card feels so fresh!',
    },
    {
      post: createdPosts[0]._id,
      author: maya._id,
      text: 'Love the spacing rhythm here. Clean and effortless to scan.',
    },
    {
      post: createdPosts[1]._id,
      author: devon._id,
      text: 'Sub-12ms queries feel like magic when scrolling a live feed.',
    },
    {
      post: createdPosts[2]._id,
      author: aria._id,
      text: 'That twilight gradient is unreal — instant palette inspiration.',
    },
    {
      post: createdPosts[4]._id,
      author: liam._id,
      text: '100% agree. Small thoughtful polish wins every time.',
    },
  ];

  for (const c of commentRows) {
    await Comment.create(c);
    await Post.findByIdAndUpdate(c.post, { $inc: { commentsCount: 1 } });
  }

  // Sample notifications for Aria (demo account)
  await Notification.create([
    {
      recipient: aria._id,
      sender: liam._id,
      type: 'comment',
      post: createdPosts[0]._id,
      previewText: 'The mint accent against the soft lavender card feels so fresh!',
      read: false,
    },
    {
      recipient: aria._id,
      sender: maya._id,
      type: 'like',
      post: createdPosts[0]._id,
      previewText: 'Refining our soft lavender surface hierarchy today...',
      read: false,
    },
    {
      recipient: aria._id,
      sender: devon._id,
      type: 'follow',
      read: true,
    },
  ]);

  // Seed initial bookmark for Aria
  await Post.findByIdAndUpdate(createdPosts[2]._id, { $addToSet: { bookmarks: aria._id } });
  await Bookmark.create({ user: aria._id, post: createdPosts[2]._id });

  // Seed active 24h stories
  const storyExpiry = new Date(now + 24 * 60 * 60 * 1000);
  await Story.create([
    {
      author: aria._id,
      image: '/assets/seed/post-design-system.svg',
      textOverlay: 'Morning palette tokens in warm ivory & dusty rose.',
      expiresAt: storyExpiry,
      createdAt: minsAgo(40),
    },
    {
      author: maya._id,
      image: '/assets/seed/post-aurora-walk.svg',
      textOverlay: 'Dusk tones over Brooklyn.',
      expiresAt: storyExpiry,
      createdAt: minsAgo(90),
    },
    {
      author: liam._id,
      image: '/assets/seed/post-studio-setup.svg',
      textOverlay: 'Late-night latency tuning complete.',
      expiresAt: storyExpiry,
      createdAt: minsAgo(150),
    },
    {
      author: sofia._id,
      image: '/assets/seed/post-weekend-matcha.svg',
      textOverlay: 'Matcha + editorial print proofs.',
      expiresAt: storyExpiry,
      createdAt: minsAgo(220),
    },
  ]);

  // Seed realistic direct conversations & messages
  const keyAriaLiam = [aria._id.toString(), liam._id.toString()].sort().join(':');
  const convAriaLiam = await Conversation.create({
    participants: [aria._id, liam._id],
    participantKey: keyAriaLiam,
    lastMessageText: 'Just pushed the editorial feed typography update — let me know how it renders on mobile!',
    lastMessageSender: liam._id,
    lastMessageAt: minsAgo(18),
  });
  await Message.create([
    {
      conversation: convAriaLiam._id,
      sender: aria._id,
      text: 'Hey Liam! The new query latency numbers look super clean.',
      readBy: [aria._id, liam._id],
      createdAt: minsAgo(45),
    },
    {
      conversation: convAriaLiam._id,
      sender: liam._id,
      text: 'Just pushed the editorial feed typography update — let me know how it renders on mobile!',
      readBy: [liam._id],
      createdAt: minsAgo(18),
    },
  ]);

  const keyAriaMaya = [aria._id.toString(), maya._id.toString()].sort().join(':');
  const convAriaMaya = await Conversation.create({
    participants: [aria._id, maya._id],
    participantKey: keyAriaMaya,
    lastMessageText: 'Sending you the warm plum color study board this afternoon.',
    lastMessageSender: maya._id,
    lastMessageAt: minsAgo(110),
  });
  await Message.create([
    {
      conversation: convAriaMaya._id,
      sender: maya._id,
      text: 'Sending you the warm plum color study board this afternoon.',
      readBy: [maya._id, aria._id],
      createdAt: minsAgo(110),
    },
  ]);

  console.log('Seeded Connectly database with 5 creators, 6 posts, stories, comments, follows, bookmarks, messages, and notifications.');
}

async function ensureSeeded() {
  writeSeedAssets();
  const count = await User.countDocuments();
  if (count === 0) {
    await seedDatabase({ forceReset: false });
  }
}

if (require.main === module) {
  connectDB()
    .then(() => seedDatabase({ forceReset: true }))
    .then(() => {
      console.log('Seed script completed.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed script failed:', err);
      process.exit(1);
    });
}

module.exports = { ensureSeeded, seedDatabase };
