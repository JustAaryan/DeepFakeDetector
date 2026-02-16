// background.js - Hugging Face Inference (router) integration for Chrome extension
// Uses token stored in chrome.storage.local ('hf_token') or window.__HF_TOKEN__

let HF_MODEL = "prithivMLmods/Deep-Fake-Detector-v2-Model";
const HF_ROUTER_FOR = (model) => `https://router.huggingface.co/hf-inference/models/${model}`;

let HF_TOKEN = null;

// Ensure token is loaded (reads chrome.storage.local if needed)
async function ensureToken() {
    if (HF_TOKEN) return HF_TOKEN;
    try {
        const stored = await new Promise((resolve) => {
            chrome.storage?.local?.get(["hf_token"], (items) => {
                resolve(items?.hf_token || null);
            });
        });
        if (stored) {
            HF_TOKEN = stored;
            console.log("✓ HF_TOKEN loaded from chrome.storage.local");
            return HF_TOKEN;
        }
    } catch (e) {
        console.warn("Could not read chrome.storage:", e.message);
    }

    if (typeof window !== 'undefined' && window.__HF_TOKEN__) {
        HF_TOKEN = window.__HF_TOKEN__;
        console.log("✓ HF_TOKEN loaded from window.__HF_TOKEN__");
        return HF_TOKEN;
    }

    return null;
}

// converts base64 -> Blob (image/jpeg)
function base64ToBlob(base64) {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'image/jpeg' });
}

// New: direct router-based query using raw bytes (Blob)
async function queryHfRouter(model, blob, attempt = 1, maxAttempts = 3) {
    const apiUrl = HF_ROUTER_FOR(model);
    const token = await ensureToken();

    const headers = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    // For raw image bytes:
    headers["Content-Type"] = "image/jpeg";

    const controller = new AbortController();
    const timeoutMs = 30000;
    const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

    try {
        console.log(`[Attempt ${attempt}/${maxAttempts}] Router POST → ${apiUrl}`);
        const resp = await fetch(apiUrl, {
            method: "POST",
            headers,
            body: blob,
            signal: controller.signal
        });

        clearTimeout(timeoutHandle);
        console.log("Router response status:", resp.status);

        if (resp.status === 410) {
            const body = await resp.text().catch(() => "");
            console.error("410 Gone (router):", body || "(no body)");
            throw new Error(`Model endpoint gone (410) for ${model}: ${body}`);
        }

        if (resp.status === 401 || resp.status === 403) {
            const body = await resp.text().catch(() => "");
            console.error("Auth error (router):", resp.status, body);
            throw new Error(`Auth error ${resp.status} (router). Check HF token and access.`);
        }

        if (resp.status === 429) {
            throw new Error("Rate limited (429). Add a valid token or slow requests.");
        }

        if (resp.status === 503) {
            const txt = await resp.text().catch(() => "{}");
            console.log("503 from router (model maybe loading):", txt);
            // Attempt backoff retries if guided by estimated_time
            try {
                const parsed = txt ? JSON.parse(txt) : {};
                const wait = Math.min((parsed.estimated_time || 5) * 1000, 25000);
                if (attempt < maxAttempts) {
                    console.log(`Waiting ${(wait/1000).toFixed(1)}s before retry...`);
                    await new Promise(r => setTimeout(r, wait));
                    return queryHfRouter(model, blob, attempt + 1, maxAttempts);
                }
            } catch (e) {
                if (attempt < maxAttempts) {
                    await new Promise(r => setTimeout(r, 2000 * attempt));
                    return queryHfRouter(model, blob, attempt + 1, maxAttempts);
                }
            }
            throw new Error("503 Service Unavailable after retries");
        }

        if (!resp.ok) {
            const txt = await resp.text().catch(() => "");
            throw new Error(`HTTP ${resp.status} (router): ${txt.substring(0,200)}`);
        }

        const json = await resp.json();
        return json;

    } catch (err) {
        clearTimeout(timeoutHandle);
        if (err.name === "AbortError") throw new Error("Request timed out (30s)");
        throw err;
    }
}

// Reuse queryHfRouter from analyzeImage
async function analyzeImage(base64Image) {
    const startTime = Date.now();
    try {
        console.log("Starting analysis...");
        const blob = base64ToBlob(base64Image);
        console.log("Blob size KB:", (blob.size/1024).toFixed(2));

        const apiOutput = await queryHfRouter(HF_MODEL, blob, 1, 3);

        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);
        console.log("Raw API output:", apiOutput);

        // Parse classification output (expected array of {label,score})
        let deepfakeScore = 0, realScore = 0, confidence = 0, predictedLabel = "Unknown";

        if (Array.isArray(apiOutput) && apiOutput.length > 0) {
            const deepfakeEntry = apiOutput.find(r => r.label?.toLowerCase().includes("deepfake") || r.label?.toLowerCase().includes("fake"));
            const realEntry = apiOutput.find(r => r.label?.toLowerCase().includes("real") || r.label?.toLowerCase().includes("realism"));
            if (deepfakeEntry) deepfakeScore = deepfakeEntry.score || 0;
            if (realEntry) realScore = realEntry.score || 0;
            if (deepfakeScore > realScore) { predictedLabel = "DEEPFAKE"; confidence = deepfakeScore; } else { predictedLabel = "REAL"; confidence = realScore; }
        } else if (apiOutput && typeof apiOutput === "object") {
            // fallback: model returned object
            if (apiOutput.label && apiOutput.score) {
                const lab = (apiOutput.label || "").toLowerCase();
                if (lab.includes("fake") || lab.includes("deepfake")) {
                    deepfakeScore = apiOutput.score || 0;
                    predictedLabel = "DEEPFAKE";
                    confidence = deepfakeScore;
                } else {
                    realScore = apiOutput.score || 0;
                    predictedLabel = "REAL";
                    confidence = realScore;
                }
            }
        }

        const deepfakePercent = (deepfakeScore * 100).toFixed(2);
        const realPercent = (realScore * 100).toFixed(2);
        const confidencePercent = (confidence * 100).toFixed(2);

        console.log("ANALYSIS:", { predictedLabel, deepfakePercent, realPercent, confidencePercent, processingTime });

        const isDeepfake = deepfakeScore > 0.71;

        return { deepfake: isDeepfake, nsfw: false, scores: { deepfake: deepfakeScore, real: realScore, nsfw: 0, confidence }, prediction: predictedLabel, processingTime, raw: apiOutput };
    } catch (err) {
        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);
        console.error("analyzeImage error:", err.message);
        return { deepfake: false, nsfw: false, error: err.message, processingTime };
    }
}

// Model metadata probe helper (unchanged)
async function checkModelAvailability(model) {
    const metaUrl = `https://huggingface.co/api/models/${model}`;
    try {
        const resp = await fetch(metaUrl, { method: "GET" });
        if (!resp.ok) {
            const txt = await resp.text().catch(() => "");
            console.warn(`Model metadata GET returned ${resp.status}: ${txt}`);
            return { ok: false, status: resp.status, body: txt };
        }
        const json = await resp.json();
        console.log("Model metadata:", {
            id: json.modelId || json.id || model,
            private: json.private,
            pipeline_tag: json.pipeline_tag,
            tags: json.tags?.slice(0,5)
        });
        return { ok: true, meta: json };
    } catch (e) {
        console.warn("Model metadata fetch failed:", e.message);
        return { ok: false, error: e.message };
    }
}

// startup self-test
(async function startupSelfTest(){
    try {
        const token = await ensureToken();
        const probe = await checkModelAvailability(HF_MODEL);
        console.log("startup self_test:", { tokenPresent: !!token, probe });
    } catch (e) {
        console.warn("startup self_test failed:", e.message);
    }
})();

// message listener: self_test, analyze_frame, fetch_image, set_token
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    (async () => {
        if (msg?.type === "self_test") {
            const token = await ensureToken();
            const probe = await checkModelAvailability(HF_MODEL);
            sendResponse({ tokenPresent: !!token, probe });
            return;
        }

        if (msg?.type === "analyze_frame") {
            let responded = false;
            const timeout = setTimeout(() => {
                if (!responded) {
                    responded = true;
                    sendResponse({ deepfake: false, nsfw: false, error: "timeout" });
                }
            }, 40000);

            const token = await ensureToken();
            analyzeImage(msg.image).then(result => {
                clearTimeout(timeout);
                if (!responded) {
                    responded = true;
                    sendResponse(result);
                }
            }).catch(err => {
                clearTimeout(timeout);
                if (!responded) {
                    responded = true;
                    sendResponse({ deepfake: false, nsfw: false, error: err.message });
                }
            });

            return true;
        }

        if (msg?.type === "fetch_image") {
            fetch(msg.url).then(r => r.blob()).then(blob => {
                const reader = new FileReader();
                reader.onloadend = () => sendResponse({ success: true, base64: reader.result.split(",")[1] });
                reader.readAsDataURL(blob);
            }).catch(err => sendResponse({ success: false, error: err.message }));
            return true;
        }

        if (msg?.type === "set_token") {
            chrome.storage.local.set({ hf_token: msg.token }, () => {
                HF_TOKEN = msg.token;
                console.log("✓ Token updated");
                sendResponse({ success: true });
            });
            return true;
        }

        sendResponse({ status: "unknown_message_type" });
    })();
    return true;
});

console.log("Deepfake Detector background loaded. Model:", HF_MODEL);
