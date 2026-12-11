const mongoose = require('mongoose');

const storySchema = new mongoose.Schema(
  {
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    image: {
      type: String,
      required: [true, 'Story image is required'],
    },
    imagePublicId: {
      type: String,
      default: '',
    },
    textOverlay: {
      type: String,
      trim: true,
      maxlength: [200, 'Story caption cannot exceed 200 characters'],
      default: '',
    },
    viewedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

storySchema.index({ author: 1, expiresAt: -1 });

module.exports = mongoose.model('Story', storySchema);
