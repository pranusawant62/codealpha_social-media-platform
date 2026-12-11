function extractHashtags(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/#[a-zA-Z0-9_]{2,32}/g) || [];
  const unique = new Set(matches.map((tag) => tag.slice(1).toLowerCase()));
  return Array.from(unique);
}

module.exports = { extractHashtags };
