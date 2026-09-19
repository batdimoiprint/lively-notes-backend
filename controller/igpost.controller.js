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

function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
            case g: h = ((b - r) / d + 2) / 6; break;
            case b: h = ((r - g) / d + 4) / 6; break;
        }
    }
    return [h * 360, s * 100, l * 100];
}

function getPredominantCategories(h, s, l) {
    if (l < 15) return ["black"];
    if (l > 85 && s < 25) return ["white"];
    if (s < 12) return ["gray", "black", "white"];

    if (h >= 345 || h < 15) return ["red", "pink"];
    if (h >= 15 && h < 45) return l < 45 ? ["brown", "orange"] : ["orange", "brown"];
    if (h >= 45 && h < 70) return ["yellow", "olive", "lime"];
    if (h >= 70 && h < 165) return ["green", "lime", "olive", "teal"];
    if (h >= 165 && h < 200) return ["teal", "cyan", "lightblue"];
    if (h >= 200 && h < 260) return l > 65 ? ["lightblue", "blue", "cyan"] : ["blue", "lightblue"];
    if (h >= 260 && h < 315) return ["purple", "pink"];
    if (h >= 315 && h < 345) return ["pink", "red", "purple"];
    return [];
}

function computeImageColorScore(pic, targetHex) {
    const [tr, tg, tb] = hexToRgb(targetHex);
    const [th, ts, tl] = rgbToHsl(tr, tg, tb);
    const targetIsAchromatic = ts < 15 || tl < 12 || tl > 88;
    const targetCats = getPredominantCategories(th, ts, tl);

    let paletteScore = 0;
    let bestColor = "";
    let bestPct = 0;
    let maxSim = 0;

    // 1. Exact color palette matching
    for (const [colorHex, pct] of pic.colors || []) {
        const [pr, pg, pb] = hexToRgb(colorHex);
        const [ph, ps, pl] = rgbToHsl(pr, pg, pb);

        let sim = 0;
        if (targetIsAchromatic) {
            if (tl < 15 && pl < 25) {
                sim = Math.max(0, 1 - pl / 30);
            } else if (tl > 85 && pl > 75) {
                sim = Math.max(0, (pl - 70) / 30);
            } else if (ps < 20 && Math.abs(pl - tl) < 30) {
                sim = Math.max(0, 1 - Math.abs(pl - tl) / 30);
            }
        } else {
            const hueDiff = Math.min(Math.abs(th - ph), 360 - Math.abs(th - ph));
            if (hueDiff < 50 && ps > 12) {
                const hueSim = Math.cos((hueDiff * Math.PI) / 100); // 1 at 0deg, 0 at 50deg
                const satSim = Math.max(0, 1 - Math.abs(ts - ps) / 100);
                const litSim = Math.max(0, 1 - Math.abs(tl - pl) / 100);
                sim = Math.max(0, hueSim * 0.7 + satSim * 0.15 + litSim * 0.15);
            }
        }

        if (sim > 0.2) {
            paletteScore += (pct * sim);
            if (sim > maxSim) {
                maxSim = sim;
                bestColor = colorHex;
                bestPct = pct;
            }
        }
    }

    // 2. Predominant category percentage
    let predPct = 0;
    for (const [catName, pct] of pic.predominant || []) {
        if (targetCats.includes(catName)) {
            predPct += pct;
        }
    }

    // Fallback bestColor if palette didn't have high direct sim
    if (!bestColor && Array.isArray(pic.colors) && pic.colors.length > 0) {
        let closestDist = Infinity;
        for (const [colorHex, pct] of pic.colors) {
            const [pr, pg, pb] = hexToRgb(colorHex);
            const [ph] = rgbToHsl(pr, pg, pb);
            const hueDiff = Math.min(Math.abs(th - ph), 360 - Math.abs(th - ph));
            if (hueDiff < closestDist) {
                closestDist = hueDiff;
                bestColor = colorHex;
                bestPct = pct;
            }
        }
    }

    // Combine: 60% from exact palette weighted sum + 40% from predominant category match
    const rawScore = (paletteScore * 0.6) + (predPct * 0.4);
    const normalizedScore = Math.min(1.0, Math.max(0, rawScore / 100));

    return {
        score: Math.round(normalizedScore * 1000) / 1000,
        bestColor: bestColor || (pic.colors?.[0]?.[0] ?? ""),
        bestPct: bestPct || (pic.colors?.[0]?.[1] ?? 0),
    };
}

async function searchByColor(req, res) {
    try {
        const hex = (req.query.hex || "").replace("#", "");
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
            return res.status(400).json({ message: "Valid hex color required (e.g. #ff0000)" });
        }

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));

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

        const scored = [];
        const minThreshold = 0.02; // Require at least 2% matching color content

        for (const post of allPosts) {
            if (!Array.isArray(post.cloudinaryPics)) continue;
            for (const pic of post.cloudinaryPics) {
                if (!Array.isArray(pic.colors) || pic.colors.length === 0) continue;

                const { score, bestColor, bestPct } = computeImageColorScore(pic, hex);
                if (score < minThreshold) continue;

                scored.push({
                    public_id: pic.public_id,
                    secure_url: pic.secure_url,
                    score,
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
