import { pipeline, env } from '@xenova/transformers';
env.allowLocalModels = false;
env.useBrowserCache = false;
// Range: 0.0 - 1.0 (typically 0.5 - 0.8)
const DEEPFAKE_THRESHOLD = 0.50; // Lowered from 0.67 to reduce false positives
const CONFIDENCE_MIN = 0.40;     // Minimum confidence to make a prediction; below this = uncertain
let classifier;

async function loadModel() {
    if (!classifier) {
        classifier = await pipeline('image-classification', 'onnx-community/Deep-Fake-Detector-v2-Model-ONNX', {
            dtype: 'q4', // Quantized for smaller size and faster performance (as you suggested)
            device: 'webgpu', // Use WebGPU if available for speed (fallback to wasm)
        });
        console.log('Model loaded!');
    }
        return classifier;
}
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






console.log("Deepfake Detector loaded");


