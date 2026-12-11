const path = require('path');
const fs = require('fs');
const { v2: cloudinary } = require('cloudinary');

const uploadsDir = path.join(__dirname, '..', '..', 'uploads');

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

async function saveUploadedImage(file, subfolder = 'connectly') {
  if (!file) return { url: '', publicId: '' };

  if (isCloudinaryConfigured() && file.buffer) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: subfolder,
          resource_type: 'image',
          transformation: [{ quality: 'auto', fetch_format: 'auto' }],
        },
        (err, result) => {
          if (err) return reject(err);
          resolve({ url: result.secure_url, publicId: result.public_id });
        }
      );
      stream.end(file.buffer);
    });
  }

  return {
    url: file.filename ? `/uploads/${file.filename}` : '',
    publicId: '',
  };
}

async function deleteStoredImage(url, publicId = '') {
  try {
    if (publicId && isCloudinaryConfigured()) {
      await cloudinary.uploader.destroy(publicId);
      return;
    }
    if (url && typeof url === 'string' && url.startsWith('/uploads/')) {
      const filename = path.basename(url);
      const targetPath = path.join(uploadsDir, filename);
      if (targetPath.startsWith(uploadsDir) && fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    }
  } catch (err) {
    console.warn('[Connectly Media Cleanup]', err.message);
  }
}

module.exports = {
  isCloudinaryConfigured,
  saveUploadedImage,
  deleteStoredImage,
  uploadsDir,
};
