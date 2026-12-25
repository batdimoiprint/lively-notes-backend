const axios = require("axios");
const cloudinary = require("../config/cloudinary.config.js");
const userRepository = require("../repositories/user.repository.js");
const { isValidId } = require("../repositories/repository.util.js");

// Audio lives in Cloudinary (which files audio under "video"); the user item
// only keeps its metadata. "authenticated" means the asset is reachable only
// through its signed URL, which never leaves the backend.
const ASSET_OPTIONS = { resource_type: "video", type: "authenticated" };

function uploadAudio(userId, buffer) {
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          ...ASSET_OPTIONS,
          public_id: `pomodoro-sounds/${userId}`,
          overwrite: true,
          invalidate: true,
        },
        (error, result) => (error ? reject(error) : resolve(result))
      )
      .end(buffer);
  });
}

async function getPomodoroSound(userId) {
  if (!isValidId(userId)) {
    return { notFound: true, sound: null };
  }
  const { notFound, sound } = await userRepository.getPomodoroSound(userId);
  if (notFound || !sound) {
    return { notFound, sound: null };
  }
  const { data } = await axios.get(sound.url, { responseType: "arraybuffer" });
  return { notFound: false, sound: { ...sound, data, size: data.length } };
}

async function upsertPomodoroSound(userId, file) {
  if (!isValidId(userId) || !(await userRepository.getById(userId))) {
    return { notFound: true };
  }

  const asset = await uploadAudio(userId, file.buffer);
  const sound = {
    publicId: asset.public_id,
    url: asset.secure_url,
    mimeType: file.mimetype,
    fileName: file.originalname,
    size: file.size,
    updatedAt: new Date().toISOString(),
  };

  const { notFound } = await userRepository.setPomodoroSound(userId, sound);
  return notFound ? { notFound: true } : { notFound: false, sound };
}

async function deletePomodoroSound(userId) {
  if (!isValidId(userId)) {
    return { notFound: true };
  }
  const { notFound, sound } = await userRepository.getPomodoroSound(userId);
  if (notFound) {
    return { notFound: true };
  }
  if (sound) {
    await userRepository.setPomodoroSound(userId, null);
    await cloudinary.uploader.destroy(sound.publicId, {
      ...ASSET_OPTIONS,
      invalidate: true,
    });
  }
  return { notFound: false };
}

module.exports = {
  getPomodoroSound,
  upsertPomodoroSound,
  deletePomodoroSound,
};
