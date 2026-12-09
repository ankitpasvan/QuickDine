// Optional Cloudinary configuration for restaurant images.
// Cloudinary is only configured when ALL THREE credentials are present in
// the environment. They are placeholders in .env.example — no real keys
// exist here and none are ever invented. When unconfigured, image uploads
// fall back to local storage under backend/uploads/ (see utils/imageUpload.js)
// and the app works exactly the same from the user's point of view.

const cloudinary = require('cloudinary').v2;

const isCloudinaryConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

module.exports = { cloudinary, isCloudinaryConfigured };
