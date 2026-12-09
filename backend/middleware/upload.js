const multer = require("multer");

const maxMB = Number(process.env.UPLOAD_MAX_MB || 5);
const MAX_FILE_SIZE = maxMB * 1024 * 1024;

const imageFileFilter = (req, file, cb) => {
  if (file.mimetype && file.mimetype.startsWith("image/")) {
    cb(null, true);
  } else {
    cb(
      new Error("Only image files are allowed (JPEG, PNG, WebP, etc.)"),
      false,
    );
  }
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: imageFileFilter,
});

module.exports = { uploadImage: upload.single("image") };
