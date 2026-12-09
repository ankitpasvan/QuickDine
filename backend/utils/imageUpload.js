// Save an uploaded restaurant image and return its public URL.
// Cloudinary first (when configured); local /uploads fallback otherwise.
// Cloudinary failures also fall back to local storage — an upload problem
// must never crash the request or the app.

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { cloudinary, isCloudinaryConfigured } = require('../config/cloudinary');

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);

async function saveToCloudinary(file) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'quickdine/restaurants', resource_type: 'image' },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    stream.end(file.buffer);
  });
}

async function saveLocally(file, req) {
  const uploadsDir = path.join(__dirname, '..', 'uploads');
  await fs.mkdir(uploadsDir, { recursive: true });
  const ext = (path.extname(file.originalname || '').toLowerCase() || '.jpg');
  const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.jpg';
  const name = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
  await fs.writeFile(path.join(uploadsDir, name), file.buffer);
  // Absolute URL so the frontend (port 5173) can load it from the API (port 5000).
  const base = req ? `${req.protocol}://${req.get('host')}` : '';
  return { url: `${base}/uploads/${name}`, provider: 'local' };
}

// file: a Multer file object ({ buffer, originalname, mimetype }).
// Returns { url, provider: 'cloudinary' | 'local' }.
async function saveImage(file, req) {
  if (!file || !file.buffer) return null;
  if (isCloudinaryConfigured()) {
    try {
      const result = await saveToCloudinary(file);
      if (result && result.secure_url) {
        return { url: result.secure_url, provider: 'cloudinary' };
      }
    } catch (err) {
      console.warn('Cloudinary upload failed, falling back to local storage:', err.message);
    }
  }
  return saveLocally(file, req);
}

module.exports = { saveImage };
