function serializeUserSummary(userDoc, followingSet = null, pendingSet = null) {
  if (!userDoc) return null;
  const id = userDoc._id ? userDoc._id.toString() : String(userDoc.id || '');
  const isFollowing = followingSet ? followingSet.has(id) : false;
  const isPending = pendingSet ? pendingSet.has(id) : false;
  return {
    id,
    username: userDoc.username,
    fullName: userDoc.fullName,
    bio: userDoc.bio || '',
    avatar: userDoc.avatar || '',
    coverImage: userDoc.coverImage || '',
    website: userDoc.website || '',
    roleBadge: userDoc.roleBadge || 'Creator',
    verified: Boolean(userDoc.verified),
    isDemo: Boolean(userDoc.isDemo),
    isPrivate: Boolean(userDoc.isPrivate),
    location: userDoc.location || '',
    followersCount: userDoc.followersCount ?? 0,
    followingCount: userDoc.followingCount ?? 0,
    isFollowing,
    followStatus: isFollowing ? 'accepted' : isPending ? 'pending' : 'none',
    createdAt: userDoc.createdAt,
  };
}

function serializePost(postDoc, currentUserId = null, followingSet = null, pendingSet = null) {
  const uid = currentUserId ? currentUserId.toString() : null;
  const likesArr = Array.isArray(postDoc.likes) ? postDoc.likes.map((id) => id.toString()) : [];
  const bookmarksArr = Array.isArray(postDoc.bookmarks) ? postDoc.bookmarks.map((id) => id.toString()) : [];

  return {
    id: postDoc._id.toString(),
    author: serializeUserSummary(postDoc.author, followingSet, pendingSet),
    caption: postDoc.caption || '',
    image: postDoc.image || '',
    location: postDoc.location || '',
    hashtags: postDoc.hashtags || [],
    likesCount: postDoc.likesCount ?? likesArr.length,
    commentsCount: postDoc.commentsCount ?? 0,
    isLiked: uid ? likesArr.includes(uid) : false,
    isBookmarked: uid ? bookmarksArr.includes(uid) : false,
    createdAt: postDoc.createdAt,
    updatedAt: postDoc.updatedAt,
  };
}

function serializeComment(commentDoc) {
  return {
    id: commentDoc._id.toString(),
    postId: commentDoc.post.toString(),
    author: serializeUserSummary(commentDoc.author),
    text: commentDoc.text,
    createdAt: commentDoc.createdAt,
  };
}

module.exports = {
  serializeUserSummary,
  serializePost,
  serializeComment,
};
