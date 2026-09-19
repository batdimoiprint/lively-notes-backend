const igPostEvents = require("../service/igpost.events");
const igPostsRepository = require("../repositories/igPosts.repository.js");
const userRepository = require("../repositories/user.repository.js");
const { isValidId } = require("../repositories/repository.util.js");
const axios = require("axios");
const JSZip = require("jszip");

async function returnOneRandomPost(req, res) {
    try {
        const userId = req.user?.userId;
        if (!isValidId(userId)) {
            return res.status(400).json({ message: "Invalid user" });
        }

        const user = await userRepository.getById(userId);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const usernames = Array.isArray(user.igUsernames)
            ? user.igUsernames.map((entry) => entry?.igUsername).filter(Boolean)
            : [];

        if (usernames.length === 0) {
            return res.status(404).json({ message: "No ig usernames configured" });
        }

        const data = await igPostsRepository.getByUsernames(usernames);

        if (data.length === 0) {
            return res.status(404).json({ message: "No posts found for saved ig usernames" });
        }

        const randomPost = data[Math.floor(Math.random() * data.length)];
        return res.status(200).json(randomPost);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message });
    }
}

async function getIdolPosts(req, res) {
    try {
        const userId = req.user?.userId;
        let user;
        if (isValidId(userId)) {
            user = await userRepository.getById(userId);
        }
        if (!user) {
            user = await userRepository.getFirstUser();
        }
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const usernames = Array.isArray(user.igUsernames)
            ? user.igUsernames.map((entry) => entry?.igUsername).filter(Boolean)
            : [];

        if (usernames.length === 0) {
            return res.status(200).json([]);
        }

        const postsByUsername = await Promise.all(
            usernames.map(async (username) => {
                const posts = await igPostsRepository.getByUsername(username);

                if (posts.length === 0) {
                    return null;
                }

                const randomPost = posts[Math.floor(Math.random() * posts.length)];
                return randomPost;
            }),
        );

        const idolPosts = postsByUsername.filter(Boolean);
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        return res.status(200).json(idolPosts);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message });
    }
}

async function getNewestIdolPosts(req, res) {
    try {
        const userId = req.user?.userId;
        let user;
        if (isValidId(userId)) {
            user = await userRepository.getById(userId);
        }
        if (!user) {
            user = await userRepository.getFirstUser();
        }
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const usernames = Array.isArray(user.igUsernames)
            ? user.igUsernames.map((entry) => entry?.igUsername).filter(Boolean)
            : [];

        if (usernames.length === 0) {
            return res.status(200).json([]);
        }

        const postsByUsername = await Promise.all(
            usernames.map((username) =>
                igPostsRepository.getNewestByUsername(username),
            ),
        );

        const newestPosts = postsByUsername.filter(Boolean);
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        return res.status(200).json(newestPosts);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message });
    }
}

async function getRandomPostByUsername(req, res) {
    try {
        const username = req.params.username;
        if (!username) {
            return res.status(400).json({ message: "Username required" });
        }

        const posts = await igPostsRepository.getByUsername(username);

        if (posts.length === 0) {
            return res.status(404).json({ message: "No posts found for this username" });
        }

        const randomPost = posts[Math.floor(Math.random() * posts.length)];
        return res.status(200).json(randomPost);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message });
    }
}

async function streamIgPostsUpdates(req, res) {
    try {
        const userId = req.user?.userId;

        if (!isValidId(userId)) {
            return res.status(400).json({ message: "Invalid user" });
        }

        igPostEvents.registerIgPostsStream(userId, res);

        req.on("close", () => {
            if (!res.writableEnded) {
                res.end();
            }
        });

        return undefined;
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message });
    }
}


async function downloadImages(req, res) {
    try {
        const userId = req.user?.userId;
        if (!isValidId(userId)) {
            return res.status(400).json({ message: "Invalid user" });
        }

        const { publicIds, postId } = req.body;
        if (!publicIds || !Array.isArray(publicIds) || publicIds.length === 0) {
            return res.status(400).json({ message: "No images provided" });
        }

        // Get post info for filename
        const post = await igPostsRepository.getById(postId);
        if (!post) {
            return res.status(404).json({ message: "Post not found" });
        }

        const username = post.ownerUsername || "unknown";

        // If single image, download directly
        if (publicIds.length === 1) {
            try {
                const cloudinaryUrl = `https://res.cloudinary.com/${process.env.VITE_CLOUDINARY}/image/upload/${publicIds[0]}.jpg`;
                const response = await axios.get(cloudinaryUrl, { responseType: "arraybuffer" });

                res.setHeader("Content-Type", "image/jpeg");
                res.setHeader("Content-Disposition", `attachment; filename="${username}-image.jpg"`);
                return res.send(response.data);
            } catch (error) {
                return res.status(500).json({ message: "Failed to download image", error: error.message });
            }
        }

        // Multiple images - create ZIP
        const zip = new JSZip();

        for (let i = 0; i < publicIds.length; i++) {
            try {
                const cloudinaryUrl = `https://res.cloudinary.com/${process.env.VITE_CLOUDINARY}/image/upload/${publicIds[i]}.jpg`;
                const response = await axios.get(cloudinaryUrl, { responseType: "arraybuffer" });
                zip.file(`${username}-${i + 1}.jpg`, response.data);
            } catch (error) {
                console.error(`Failed to download image ${i + 1}:`, error.message);
            }
        }

        const zipBuffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });

        res.setHeader("Content-Type", "application/zip");
        res.setHeader("Content-Disposition", `attachment; filename="${username}-images.zip"`);
        return res.send(zipBuffer);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message });
    }
}

// --- Color search helpers ---
function hexToRgb(hex) {
    const h = hex.replace("#", "");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function colorDistance(rgb1, rgb2) {
    // ponytail: Euclidean RGB is good enough for palette matching; upgrade to CIELAB if users complain
    return Math.sqrt(
        (rgb1[0] - rgb2[0]) ** 2 +
        (rgb1[1] - rgb2[1]) ** 2 +
        (rgb1[2] - rgb2[2]) ** 2,
    );
}

// Max possible RGB distance is sqrt(3 * 255^2) ≈ 441.67
const MAX_DISTANCE = Math.sqrt(3 * 255 * 255);

async function searchByColor(req, res) {
    try {
        const hex = (req.query.hex || "").replace("#", "");
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
            return res.status(400).json({ message: "Valid hex color required (e.g. #ff0000)" });
        }

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));

        const targetRgb = hexToRgb(hex);

        const userId = req.user?.userId;
        let user;
        if (isValidId(userId)) {
            user = await userRepository.getById(userId);
        }
        if (!user) {
            user = await userRepository.getFirstUser();
        }
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const usernames = Array.isArray(user.igUsernames)
            ? user.igUsernames.map((entry) => entry?.igUsername).filter(Boolean)
            : [];

        if (usernames.length === 0) {
            return res.status(200).json({ images: [], total: 0, page, totalPages: 0 });
        }

        const allPosts = await igPostsRepository.getByUsernames(usernames);

        // Score each image: weighted similarity = Σ(percentage * (1 - dist/maxDist))
        const scored = [];
        for (const post of allPosts) {
            if (!Array.isArray(post.cloudinaryPics)) continue;
            for (const pic of post.cloudinaryPics) {
                if (!Array.isArray(pic.colors) || pic.colors.length === 0) continue;

                let score = 0;
                let bestColor = "";
                let bestPct = 0;
                let bestSim = 0;

                for (const [colorHex, pct] of pic.colors) {
                    const picRgb = hexToRgb(colorHex);
                    const dist = colorDistance(targetRgb, picRgb);
                    const similarity = 1 - dist / MAX_DISTANCE;
                    score += (pct / 100) * similarity;

                    if (similarity > bestSim) {
                        bestSim = similarity;
                        bestColor = colorHex;
                        bestPct = pct;
                    }
                }

                scored.push({
                    public_id: pic.public_id,
                    secure_url: pic.secure_url,
                    score: Math.round(score * 1000) / 1000,
                    matchedColor: bestColor,
                    matchedPercentage: bestPct,
                    postUrl: post.url,
                    ownerUsername: post.ownerUsername,
                    caption: post.caption || "",
                });
            }
        }

        scored.sort((a, b) => b.score - a.score);

        const total = scored.length;
        const totalPages = Math.ceil(total / limit);
        const start = (page - 1) * limit;
        const images = scored.slice(start, start + limit);

        return res.status(200).json({ images, total, page, totalPages });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message });
    }
}

module.exports = { returnOneRandomPost, getIdolPosts, getNewestIdolPosts, getRandomPostByUsername, streamIgPostsUpdates, downloadImages, searchByColor };
