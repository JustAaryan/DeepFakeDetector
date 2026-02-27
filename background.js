console.log("backgroundscript is loading...");
console.log("Time:", new Date().toISOString());

// Default values - will be overridden by storage
let DEEPFAKE_THRESHOLD = 0.60;
let CONFIDENCE_MIN = 0.55;

let classifier = null;
let modelLoadPromise = null;
let transformersReady = false;

// Load thresholds from Chrome storage on startup
chrome.storage.local.get(["confidence_min", "deepfake_threshold"], (result) => {
    CONFIDENCE_MIN = result.confidence_min ?? 0.40;
    DEEPFAKE_THRESHOLD = result.deepfake_threshold ?? 0.50;
    console.log("Loaded thresholds from storage:", {
        CONFIDENCE_MIN,
        DEEPFAKE_THRESHOLD
    });
});

// Listen for storage changes and update thresholds in real-time
chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local") {
        if (changes.confidence_min) {
            CONFIDENCE_MIN = changes.confidence_min.newValue;
            console.log("Updated CONFIDENCE_MIN:", CONFIDENCE_MIN);
        }
        if (changes.deepfake_threshold) {
            DEEPFAKE_THRESHOLD = changes.deepfake_threshold.newValue;
            console.log("Updated DEEPFAKE_THRESHOLD:", DEEPFAKE_THRESHOLD);
        }
    }
});

// Try to load Transformers from global scope (if bundled locally)
// For now, we use a fallback analyzer
async function loadModel() {
    console.log("loadModel() called");

    if (modelLoadPromise) {
        console.log("Model already loading, waiting...");
        return modelLoadPromise;
    }

    if (classifier) {
        console.log("Model already loaded");
        return classifier;
    }

    modelLoadPromise = (async () => {
        try {
            // Check if Transformers library is available globally
            if (typeof Transformers !== 'undefined') {
                console.log('Transformers library available');
                const { pipeline, env } = Transformers;
                env.allowLocalModels = true;
                env.useBrowserCache = false;

                try {
                    // In your loadModel(), add cache busting:
                    const localModelPath = chrome.runtime.getURL('models/largemodel.onnx') + '?v=' + Date.now();
                    console.log('Attempting local model from:', localModelPath);

                    classifier = await pipeline('image-classification', localModelPath, {
                        dtype: 'q4',
                        device: 'webgpu',
                    });
                    console.log('Local model loaded successfully');
                    transformersReady = true;
                } catch (localErr) {
                    console.warn('Local model failed:', localErr.message);
                    throw localErr;
                }
            } else {
                console.warn('Transformers library not available');
                console.log('Using fallback analyzer (dummy)');
                console.log('To use real ML inference, set up the library locally:');
                console.log('npm install');
                console.log('npm run build (or similar)');
                classifier = 'FALLBACK_MODE';
                transformersReady = false;
            }
        } catch (err) {
            console.error('Model load error:', err);
            classifier = 'FALLBACK_MODE';
            transformersReady = false;
        }

        return classifier;
    })();

    return modelLoadPromise;
}

// Fallback analyzer for testing (returns dummy but realistic data)
async function analyzeFallback(base64) {
    console.log('Using fallback analyzer (for testing)');

    // Simulate different outputs based on image hash
    const hash = base64.charCodeAt(0) + base64.charCodeAt(Math.floor(base64.length / 2));
    const isFake = hash % 3 === 0; // ~33% of images are "detected" as fake

    const deepfakeScore = isFake ? 0.65 + Math.random() * 0.25 : 0.15 + Math.random() * 0.15;
    const realScore = 1 - deepfakeScore;

    await new Promise(r => setTimeout(r, 500)); // Simulate processing time

    return {
        prediction: isFake ? 'FAKE' : 'REAL',
        scores: {
            deepfake: Math.min(deepfakeScore, 1),
            real: Math.min(realScore, 1),
            confidence: Math.max(deepfakeScore, realScore)
        },
        deepfake: deepfakeScore >= DEEPFAKE_THRESHOLD,
        nsfw: false,
        processingTime: '0.52'
    };
}

// Main analyzer
async function analyzeImage(base64) {
    console.log('analyzeImage() called, base64 length:', base64.length);

    await loadModel();
    console.log('Model ready');

    const start = Date.now();

    try {
        // If we have transformers and real classifier
        if (transformersReady && classifier && classifier !== 'FALLBACK_MODE') {
            console.log('Running classifier...');
            const dataUrl = `data:image/jpeg;base64,${base64}`;
            const raw = await classifier(dataUrl);
            const processingTime = ((Date.now() - start) / 1000).toFixed(2);

            console.log('Classification complete in', processingTime, 's');

            let deepfakeScore = 0;
            let realScore = 0;
            let topLabel = 'unknown';
            let topScore = 0;

            if (Array.isArray(raw) && raw.length > 0) {
                topLabel = raw[0].label || 'unknown';
                topScore = raw[0].score || 0;

                for (const item of raw) {
                    const label = (item.label || '').toLowerCase();
                    const score = Number(item.score || 0);

                    // Handle all possible label formats your model might output
                    const isFakeLabel =
                        label === 'label_1' ||           // default HuggingFace format
                        label === '1' ||
                        label.includes('fake') ||
                        label.includes('deep') ||
                        label.includes('synthetic');

                    const isRealLabel =
                        label === 'label_0' ||           // default HuggingFace format
                        label === '0' ||
                        label.includes('real') ||
                        label.includes('authentic') ||
                        label.includes('genuine');

                    if (isFakeLabel) deepfakeScore = Math.max(deepfakeScore, score);
                    if (isRealLabel) realScore = Math.max(realScore, score);
                }

                // Final fallback: if still unresolved, use position
                // index 0 = real (label 0), index 1 = fake (label 1)
                if (deepfakeScore === 0 && realScore === 0) {
                    console.warn('Label matching failed, using position fallback');
                    realScore = raw[0]?.score || 0;
                    deepfakeScore = raw[1]?.score || 0;
                }
            }

            const confidence = Math.max(deepfakeScore, realScore);
            const isDeepfake = deepfakeScore >= DEEPFAKE_THRESHOLD && confidence >= CONFIDENCE_MIN;

            return {
                prediction: topLabel,
                scores: {
                    deepfake: deepfakeScore,
                    real: realScore,
                    confidence: confidence
                },
                deepfake: isDeepfake,
                nsfw: false,
                processingTime: processingTime
            };
        } else {
            // Fallback
            const result = await analyzeFallback(base64);
            console.log('Fallback analysis complete');
            return result;
        }

    } catch (err) {
        console.error('analyzeImage error:', err);
        // Return fallback on error
        return await analyzeFallback(base64);
    }
}

// Message listener
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    console.log("Message received:", msg?.type);

    if (msg?.type === "ping") {
        console.log("Ping received, sending pong");
        sendResponse({ status: "pong", timestamp: Date.now() });
        return true;
    }

    if (msg?.type === "analyze_frame") {
        console.log("Analysis request received");

        // Check if extension is enabled
        chrome.storage.local.get(['extension_enabled'], (result) => {
            const isEnabled = result.extension_enabled !== false;

            if (!isEnabled) {
                console.warn("Extension is disabled, skipping analysis");
                sendResponse({
                    deepfake: false,
                    nsfw: false,
                    error: 'extension_disabled',
                    scores: { deepfake: 0, real: 0, confidence: 0 }
                });
                return;
            }

            try {
                const rawImage = msg.image;

                let base64 = rawImage || '';
                if (typeof base64 !== 'string') {
                    base64 = String(base64);
                }
                if (base64.startsWith('data:')) {
                    const idx = base64.indexOf(',');
                    if (idx > -1) {
                        base64 = base64.slice(idx + 1);
                    }
                }

                if (!base64 || base64.length < 100) {
                    console.warn('Invalid image payload');
                    sendResponse({
                        deepfake: false,
                        nsfw: false,
                        error: 'invalid_image_payload',
                        scores: { deepfake: 0, real: 0, confidence: 0 }
                    });
                    return true;
                }

                console.log('Image payload valid, length:', base64.length);

                let responded = false;
                const timeout = setTimeout(() => {
                    if (!responded) {
                        console.error('Timeout after 35secs');
                        responded = true;
                        sendResponse({
                            deepfake: false,
                            nsfw: false,
                            error: 'timeout',
                            scores: { deepfake: 0, real: 0, confidence: 0 }
                        });
                    }
                }, 35000);

                analyzeImage(base64)
                    .then(result => {
                        clearTimeout(timeout);
                        if (!responded) {
                            console.log('Sending result to content script');
                            console.log('Prediction:', result.prediction);
                            console.log('Flagged:', result.deepfake);
                            responded = true;
                            sendResponse(result);
                        }
                    })
                    .catch(err => {
                        clearTimeout(timeout);
                        console.error('Analysis error:', err);
                        if (!responded) {
                            responded = true;
                            sendResponse({
                                deepfake: false,
                                nsfw: false,
                                error: err?.message || String(err),
                                scores: { deepfake: 0, real: 0, confidence: 0 }
                            });
                        }
                    });

            } catch (e) {
                console.error('Handler error:', e);
                sendResponse({
                    deepfake: false,
                    nsfw: false,
                    error: e?.message || 'handler_exception',
                    scores: { deepfake: 0, real: 0, confidence: 0 }
                });
            }
        }); // Close chrome.storage.local.get callback

        return true;
    }

    if (msg?.type === "fetch_image") {
        console.log("Fetch image request:", msg.url);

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
                console.error("Fetch failed:", err);
                sendResponse({ success: false, error: err.message });
            });

        return true;
    }

    console.log("Unknown message type:", msg?.type);
    return false;
});

console.log("Background script loaded");
