const mongoose = require('mongoose');
const User = require('../models/User');
const Follow = require('../models/Follow');

async function getFollowSets(userId) {
  if (!userId) return { followingSet: new Set(), pendingSet: new Set() };
  const rows = await Follow.find({ follower: userId }).select('following status').lean();
  const followingSet = new Set();
  const pendingSet = new Set();
  for (const row of rows) {
    const id = row.following.toString();
    if (row.status === 'pending') {
      pendingSet.add(id);
    } else {
      followingSet.add(id);
    }
  }
  return { followingSet, pendingSet };
}

async function getBlockedContext(currentUser) {
  if (!currentUser?._id) {
    return { excludedIds: [], excludedSet: new Set(), blockedByMeSet: new Set(), blockedMeSet: new Set() };
  }
  const myBlocked = Array.isArray(currentUser.blockedUsers)
    ? currentUser.blockedUsers.map((id) => id.toString())
    : [];
  const blockedByOthersRows = await User.find({ blockedUsers: currentUser._id }).select('_id').lean();
  const blockedMeIds = blockedByOthersRows.map((u) => u._id.toString());
  const combined = new Set([...myBlocked, ...blockedMeIds]);
  return {
    excludedIds: Array.from(combined).map((id) => new mongoose.Types.ObjectId(id)),
    excludedSet: combined,
    blockedByMeSet: new Set(myBlocked),
    blockedMeSet: new Set(blockedMeIds),
  };
}

/**
 * Returns ObjectIds of authors that should be hidden from feeds/discover/stories
 * (blocked users either way + private accounts not followed by currentUser).
 */
async function getHiddenAuthorIds(currentUser, followingSet) {
  const { excludedSet } = await getBlockedContext(currentUser);
  const privateUsers = await User.find({ isPrivate: true }).select('_id').lean();
  const myId = currentUser?._id?.toString();

  for (const pu of privateUsers) {
    const pid = pu._id.toString();
    if (pid !== myId && !followingSet.has(pid)) {
      excludedSet.add(pid);
    }
  }

  return Array.from(excludedSet).map((id) => new mongoose.Types.ObjectId(id));
}

module.exports = {
  getFollowSets,
  getBlockedContext,
  getHiddenAuthorIds,
};
