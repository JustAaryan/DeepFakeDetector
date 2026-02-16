const HF_MODEL = "prithivMLmods/Deep-Fake-Detector-v2-Model";
const HF_API_URL = `https://router.huggingface.co/hf-inference/models/prithivMLmods/Deep-Fake-Detector-v2-Model`;
const HF_API_TOKEN = ""; // Empty for public access

// Deepfake detection thresholds (adjust for sensitivity).
// A higher DEEPFAKE_THRESHOLD is more conservative (fewer false positives).
// Range: 0.0 - 1.0 (typically 0.5 - 0.8)
// Try: 0.60 for balanced, 0.70+ for very conservative, 0.50 for sensitive
const DEEPFAKE_THRESHOLD = 0.50; // Lowered from 0.67 to reduce false positives
const CONFIDENCE_MIN = 0.40;     // Minimum confidence to make a prediction; below this = uncertain

// Helper: read token from chrome.storage.local (service worker can access this)
function getStoredToken() {
    return new Promise(resolve => {
        try {
            chrome.storage.local.get(['HF_API_TOKEN'], result => {
                resolve(result?.HF_API_TOKEN || '');
            });
        } catch (e) {
            resolve('');
        }
    });
}

// Listen for requests from content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    console.log("Background received message:", msg.type);
    
    if (msg.type === "analyze_frame") {
        console.log("Starting deepfake analysis...");
        
        let responded = false;
        const timeout = setTimeout(() => {
            if (!responded) {
                console.error("API timeout - sending default response");
                responded = true;
                sendResponse({ deepfake: false, nsfw: false, error: "timeout" });
            }
        }, 35000);
        
        analyzeImage(msg.image).then(result => {
            clearTimeout(timeout);
            if (!responded) {
                console.log("Analysis complete:", result);
                responded = true;
                sendResponse(result);
            }
        }).catch(err => {
            clearTimeout(timeout);
            if (!responded) {
                console.error("Error in analyzeImage:", err);
                responded = true;
                sendResponse({ deepfake: false, nsfw: false, error: err.message });
            }
        });
        
        return true;
    }
    
    if (msg.type === "fetch_image") {
        console.log("Fetching CORS-protected image:", msg.url);
        
        fetch(msg.url)
            .then(response => response.blob())
            .then(blob => {
                const reader = new FileReader();
                reader.onloadend = () => {
                    const base64 = reader.result.split(',')[1];
                    sendResponse({ success: true, base64: base64 });
                };
                reader.readAsDataURL(blob);
            })
            .catch(err => {
                console.error("Failed to fetch image:", err);
                sendResponse({ success: false, error: err.message });
            });
        
        return true;
    }
    
    sendResponse({ status: "unknown_message_type" });
    return true;
});

// Convert base64 to blob for Hugging Face API
function base64ToBlob(base64) {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'image/jpeg' });
}

// Main Analysis Function using EfficientNetB4
async function analyzeImage(base64Image) {
    const startTime = Date.now();
    
    try {
        console.log("Preparing EfficientNetB4 analysis...");
        console.log("Image data length:", base64Image.length, "chars");
        
        const blob = base64ToBlob(base64Image);
        console.log("Blob size:", (blob.size / 1024).toFixed(2), "KB");

        const headers = {
            "Content-Type": "image/jpeg"
        };

        // Prefer token stored in chrome.storage; fall back to the build-time/default HF_API_TOKEN.
        const storedToken = await getStoredToken();
        const tokenToUse = (storedToken && storedToken !== "null" && storedToken.trim() !== "") ? storedToken : HF_API_TOKEN;

        if (tokenToUse && tokenToUse !== "null" && tokenToUse.trim() !== "") {
            headers["Authorization"] = `Bearer ${tokenToUse}`;
            const tokenSource = storedToken ? "popup storage" : "build-time default";
            console.log(`Using HF token from ${tokenSource} for faster inference (token starts with: ${tokenToUse.substring(0, 7)}...)`);
        } else {
            console.log("No valid HF API token available — using public inference (may be slower or rate-limited)");
        }

        console.log("Sending to EfficientNetB4 model...");
        console.log("Model:", HF_MODEL);
        
        const response = await fetch(HF_API_URL, {
            method: "POST",
            headers: headers,
            body: blob
        });

        console.log("Response status:", response.status);
        
        if (!response.ok) {
            const errorText = await response.text();
            console.error("API Error:", response.status, errorText);
            
            // Handle 402 Payment Required (rate limit / quota exceeded)
            if (response.status === 402) {
                const errMsg = "HF API quota exceeded. Please add a valid token in the extension popup (https://huggingface.co/settings/tokens).";
                console.error(errMsg);
                throw new Error(errMsg);
            }
            
            // Handle 401 Unauthorized (invalid token)
            if (response.status === 401) {
                const errMsg = "Invalid or expired HF token. Check token in extension popup.";
                console.error(errMsg);
                throw new Error(errMsg);
            }
            
            // Handle model loading (503 Service Unavailable)
            if (response.status === 503) {
                try {
                    const errorData = JSON.parse(errorText);
                    if (errorData.estimated_time) {
                        const waitTime = Math.min(errorData.estimated_time * 1000, 25000);
                        console.log(`PrithvNetB4 model loading, estimated wait: ${(waitTime/1000).toFixed(1)}s`);
                        await new Promise(resolve => setTimeout(resolve, waitTime));
                        return analyzeImage(base64Image); // Retry
                    }
                } catch (e) {
                    console.log("Model loading, waiting 20 seconds...");
                    await new Promise(resolve => setTimeout(resolve, 20000));
                    return analyzeImage(base64Image); // Retry
                }
            }
            
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);
        
        console.log("PrithivNetB4 Response:", data);
        console.log("Processing time:", processingTime, "seconds");

        // Parse EfficientNetB4 response
        // Expected format: [{"label": "REAL", "score": 0.XX}, {"label": "FAKE", "score": 0.YY}]
        
        let deepfakeScore = 0;
        let realScore = 0;
        let confidence = 0;
        let predictedLabel = "Unknown";
        
        if (Array.isArray(data)) {
            // Find fake and real scores
            const fakeResult = data.find(r => 
                r.label?.toUpperCase().includes('FAKE') || 
                r.label?.toUpperCase().includes('DEEPFAKE')
            );
            
            const realResult = data.find(r =>
                r.label?.toUpperCase().includes('REAL')
            );
            
            if (fakeResult) {
                deepfakeScore = fakeResult.score;
            }
            
            if (realResult) {
                realScore = realResult.score;
            }
            
            // Confidence is the highest score
            confidence = Math.max(deepfakeScore, realScore);
            
            // Determine prediction based on which score is higher
            if (realScore > deepfakeScore) {
                predictedLabel = "REAL";
            } else if (deepfakeScore > realScore) {
                predictedLabel = "FAKE";
            } else {
                predictedLabel = "UNCERTAIN";
            }
        }

        const deepfakePercent = (deepfakeScore * 100).toFixed(2);
        const realPercent = (realScore * 100).toFixed(2);
        const confidencePercent = (confidence * 100).toFixed(2);
        
        console.log("Analysis Results:");
        console.log(`Deepfake Score: ${deepfakePercent}%`);
        console.log(`Real Score: ${realPercent}%`);
        console.log(`Prediction: ${predictedLabel} (confidence: ${confidencePercent}%)`);
        console.log(`Detection threshold: ${(DEEPFAKE_THRESHOLD * 100).toFixed(0)}%`);

        // Determine if deepfake: only flag as deepfake if:
        // 1. deepfakeScore > DEEPFAKE_THRESHOLD AND
        // 2. deepfakeScore > realScore (not ambiguous)
        const isDeepfake = deepfakeScore > DEEPFAKE_THRESHOLD && deepfakeScore > realScore;

        return {
            deepfake: isDeepfake,
            nsfw: false, // This model doesn't detect NSFW
            scores: { 
                deepfake: deepfakeScore,
                real: realScore,
                nsfw: 0,
                confidence: confidence
            },
            prediction: predictedLabel,
            processingTime: processingTime,
            raw: data
        };

    } catch (err) {
        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);
        
        console.error("EfficientNetB4 error:", err);
        console.error("Failed after:", processingTime, "seconds");
        
        return { 
            deepfake: false, 
            nsfw: false, 
            error: err.message,
            processingTime: processingTime
        };
    }
}

console.log("Deepfake Detector loaded");
console.log("Model: EfficientNetB4 (ReDeepFake)");
console.log("Architecture: CNN-based EfficientNetB4");
console.log("Trained on: DFDC Dataset (100K+ images)");
console.log("Optimized for: Real vs Fake image detection");

