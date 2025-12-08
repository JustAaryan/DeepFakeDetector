// background.js - Browser-compatible Hugging Face Inference API
// Token injected via environment or chrome.storage

const HF_MODEL = "prithivMLmods/Deep-Fake-Detector-v2-Model";
const HF_API_URL = `https://api-inference.huggingface.co/models/${HF_MODEL}`;

let HF_TOKEN = null;

// Initialize token from environment or chrome.storage
(async () => {
    // Check chrome.storage first (user-provided or runtime)
    try {
        const result = await new Promise((resolve) => {
            chrome.storage?.local?.get(["hf_token"], (items) => {
                resolve(items?.hf_token || null);
            });
        });
        if (result) {
            HF_TOKEN = result;
            console.log("✓ HF_TOKEN loaded from chrome.storage.local");
            return;
        }
    } catch (e) {
        console.warn("Could not access chrome.storage:", e.message);
    }

    // Fallback: try window or global environment (for bundled builds)
    if (typeof window !== 'undefined' && window.__HF_TOKEN__) {
        HF_TOKEN = window.__HF_TOKEN__;
        console.log("✓ HF_TOKEN loaded from window.__HF_TOKEN__");
    }

    if (!HF_TOKEN) {
        console.warn("⚠️ HF_TOKEN not configured.");
        console.warn("Set via: chrome.storage.local.set({hf_token: 'hf_...'})");
    }
})();

function base64ToBlob(base64) {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return new Blob([bytes], { type: "image/jpeg" });
}

async function postToHfInference(blob, token, attempt = 1, maxAttempts = 3) {
    const headers = {
        "Content-Type": "image/jpeg"
    };

    if (token) {
        headers["Authorization"] = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timeoutMs = 30000;
    const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

    try {
        console.log(`[Attempt ${attempt}/${maxAttempts}] Posting to ${HF_API_URL}`);

        const response = await fetch(HF_API_URL, {
            method: "POST",
            headers,
            body: blob,
            signal: controller.signal
        });

        clearTimeout(timeoutHandle);

        const statusCode = response.status;
        console.log(`API Response Status: ${statusCode}`);

        // Handle 410 Gone
        if (statusCode === 410) {
            const errorText = await response.text().catch(() => "");
            console.error("410 Gone: Model endpoint no longer exists", errorText);
            throw new Error(`Model endpoint gone (410). Check if model exists on Hugging Face.`);
        }

        // Handle 429 Rate Limited
        if (statusCode === 429) {
            console.error("429 Rate Limited: Too many requests");
            throw new Error("Rate limited (429). Add a valid HF token or wait before retrying.");
        }

        // Handle 503 Service Unavailable (model loading)
        if (statusCode === 503) {
            const errorText = await response.text().catch(() => "{}");
            console.log("503 Service Unavailable: Model is loading or unavailable");

            try {
                const errorData = JSON.parse(errorText);
                const waitTime = Math.min((errorData.estimated_time || 10) * 1000, 25000);
                if (attempt < maxAttempts) {
                    console.log(`Waiting ${(waitTime / 1000).toFixed(1)}s before retry...`);
                    await new Promise(r => setTimeout(r, waitTime));
                    return postToHfInference(blob, token, attempt + 1, maxAttempts);
                }
            } catch (e) {
                if (attempt < maxAttempts) {
                    const waitTime = 2000 * attempt;
                    console.log(`Waiting ${(waitTime / 1000).toFixed(1)}s before retry...`);
                    await new Promise(r => setTimeout(r, waitTime));
                    return postToHfInference(blob, token, attempt + 1, maxAttempts);
                }
            }

            throw new Error(`Model unavailable (503) after ${attempt} attempts`);
        }

        if (!response.ok) {
            const errorText = await response.text().catch(() => "");
            throw new Error(`HTTP ${statusCode}: ${errorText.substring(0, 150)}`);
        }

        const result = await response.json();
        console.log("API Response:", result);
        return result;

    } catch (error) {
        clearTimeout(timeoutHandle);
        if (error.name === "AbortError") {
            throw new Error("Request timeout (30s exceeded)");
        }
        throw error;
    }
}

async function analyzeImage(base64Image) {
    const startTime = Date.now();

    try {
        console.log("Starting analysis...");
        console.log("Image base64 length:", base64Image.length, "characters");

        const blob = base64ToBlob(base64Image);
        console.log("Image blob size:", (blob.size / 1024).toFixed(2), "KB");

        if (!HF_TOKEN) {
            console.warn("No HF_TOKEN set. Attempting public API (may fail or be slow)...");
        }

        const apiOutput = await postToHfInference(blob, HF_TOKEN);

        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);

        console.log("Raw API output:", apiOutput);

        // Parse classification output
        let deepfakeScore = 0;
        let realScore = 0;
        let confidence = 0;
        let predictedLabel = "Unknown";

        if (Array.isArray(apiOutput) && apiOutput.length > 0) {
            console.log("Parsing array response with", apiOutput.length, "entries");

            const deepfakeEntry = apiOutput.find(r =>
                r.label?.toLowerCase().includes("deepfake") ||
                r.label?.toLowerCase().includes("fake")
            );

            const realEntry = apiOutput.find(r =>
                r.label?.toLowerCase().includes("real") ||
                r.label?.toLowerCase().includes("realism")
            );

            if (deepfakeEntry) {
                deepfakeScore = deepfakeEntry.score || 0;
                console.log("Deepfake score:", deepfakeScore);
            }

            if (realEntry) {
                realScore = realEntry.score || 0;
                console.log("Real score:", realScore);
            }

            if (deepfakeScore > realScore) {
                predictedLabel = "DEEPFAKE";
                confidence = deepfakeScore;
            } else {
                predictedLabel = "REAL";
                confidence = realScore;
            }
        } else if (apiOutput && typeof apiOutput === "object") {
            console.log("Model returned object (not array), attempting to extract scores...");
            // Some models may return different structures
            if (apiOutput.deepfake !== undefined) {
                deepfakeScore = apiOutput.deepfake;
                predictedLabel = deepfakeScore > 0.5 ? "DEEPFAKE" : "REAL";
                confidence = deepfakeScore;
            }
        }

        const deepfakePercent = (deepfakeScore * 100).toFixed(2);
        const realPercent = (realScore * 100).toFixed(2);
        const confidencePercent = (confidence * 100).toFixed(2);

        console.log("═══════════════════════════════════");
        console.log("ANALYSIS RESULTS:");
        console.log(`Prediction: ${predictedLabel}`);
        console.log(`Deepfake: ${deepfakePercent}% | Real: ${realPercent}%`);
        console.log(`Confidence: ${confidencePercent}%`);
        console.log(`Processing Time: ${processingTime}s`);
        console.log("═══════════════════════════════════");

        const isDeepfake = deepfakeScore > 0.50;

        return {
            deepfake: isDeepfake,
            nsfw: false,
            scores: {
                deepfake: deepfakeScore,
                real: realScore,
                nsfw: 0,
                confidence: confidence
            },
            prediction: predictedLabel,
            processingTime,
            raw: apiOutput
        };

    } catch (error) {
        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);

        console.error("Analysis failed:", error.message);
        console.error("Processing time:", processingTime, "seconds");

        return {
            deepfake: false,
            nsfw: false,
            error: error.message,
            processingTime
        };
    }
}

// Message listener
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    console.log("Message received:", msg.type);

    if (msg?.type === "analyze_frame") {
        let responded = false;
        const timeout = setTimeout(() => {
            if (!responded) {
                console.warn("Response timeout - sending default");
                responded = true;
                sendResponse({ deepfake: false, nsfw: false, error: "timeout" });
            }
        }, 40000);

        analyzeImage(msg.image)
            .then(result => {
                clearTimeout(timeout);
                if (!responded) {
                    responded = true;
                    sendResponse(result);
                }
            })
            .catch(err => {
                clearTimeout(timeout);
                if (!responded) {
                    responded = true;
                    sendResponse({ deepfake: false, nsfw: false, error: err.message });
                }
            });

        return true; // keep channel open
    }

    if (msg?.type === "fetch_image") {
        fetch(msg.url)
            .then(r => r.blob())
            .then(blob => {
                const reader = new FileReader();
                reader.onloadend = () => {
                    const base64 = reader.result.split(",")[1];
                    sendResponse({ success: true, base64 });
                };
                reader.readAsDataURL(blob);
            })
            .catch(err => {
                sendResponse({ success: false, error: err.message });
            });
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
    return true;
});

console.log("═══════════════════════════════════════════════════════");
console.log("🔍 Deepfake Detector - Background Service Active");
console.log("═══════════════════════════════════════════════════════");
console.log("Model:", HF_MODEL);
console.log("API: Hugging Face Inference (browser-native fetch)");
console.log("Token Status:", HF_TOKEN ? "✓ Configured" : "⚠️ Not set");
console.log("═══════════════════════════════════════════════════════");