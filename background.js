import { InferenceClient } from "@huggingface/inference";

// Initialize Hugging Face Inference Client
// Get free token at: https://huggingface.co/settings/tokens
const HF_API_TOKEN = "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";
const HF_MODEL = "prithivMLmods/Deep-Fake-Detector-v2-Model";

const client = new InferenceClient(HF_API_TOKEN);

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

// Main Analysis Function using Hugging Face InferenceClient
async function analyzeImage(base64Image) {
    const startTime = Date.now();
    
    try {
        console.log("Preparing deepfake analysis...");
        console.log("Image data length:", base64Image.length, "chars");
        
        const blob = base64ToBlob(base64Image);
        console.log("Blob size:", (blob.size / 1024).toFixed(2), "KB");

        console.log("Sending to Hugging Face model:", HF_MODEL);
        
        // Use InferenceClient for image classification
        const output = await client.imageClassification({
            data: blob,
            model: HF_MODEL
        });

        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);
        
        console.log("API Response:", output);
        console.log("Processing time:", processingTime, "seconds");

        // Parse image classification response
        // Expected format: [{"label": "Realism", "score": 0.XX}, {"label": "Deepfake", "score": 0.YY}]
        
        let deepfakeScore = 0;
        let realScore = 0;
        let confidence = 0;
        let predictedLabel = "Unknown";
        
        if (Array.isArray(output)) {
            // Find deepfake and real scores
            const fakeResult = output.find(r => 
                r.label?.toLowerCase().includes('deepfake') || 
                r.label?.toLowerCase().includes('fake')
            );
            
            const realResult = output.find(r =>
                r.label?.toLowerCase().includes('real') ||
                r.label?.toLowerCase().includes('realism')
            );
            
            if (fakeResult) {
                deepfakeScore = fakeResult.score;
            }
            
            if (realResult) {
                realScore = realResult.score;
            }
            
            // Determine prediction based on highest score
            if (deepfakeScore > realScore) {
                predictedLabel = "DEEPFAKE";
                confidence = deepfakeScore;
            } else {
                predictedLabel = "REAL";
                confidence = realScore;
            }
        }

        const deepfakePercent = (deepfakeScore * 100).toFixed(2);
        const realPercent = (realScore * 100).toFixed(2);
        const confidencePercent = (confidence * 100).toFixed(2);
        
        console.log("═══════════════════════════════════");
        console.log("Analysis Results:");
        console.log(`Prediction: ${predictedLabel}`);
        console.log(`Deepfake Score: ${deepfakePercent}%`);
        console.log(`Real Score: ${realPercent}%`);
        console.log(`Confidence: ${confidencePercent}%`);
        console.log(`Processing Time: ${processingTime}s`);
        console.log("═══════════════════════════════════");

        // Threshold: Consider deepfake if score > 50%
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
            processingTime: processingTime,
            raw: output
        };

    } catch (err) {
        const endTime = Date.now();
        const processingTime = ((endTime - startTime) / 1000).toFixed(2);
        
        console.error("Deepfake detection error:", err);
        console.error("Failed after:", processingTime, "seconds");
        
        return { 
            deepfake: false, 
            nsfw: false, 
            error: err.message,
            processingTime: processingTime
        };
    }
}

console.log("═══════════════════════════════════════════════════════");
console.log("🔍 Deepfake Detector - Background Service Active");
console.log("═══════════════════════════════════════════════════════");
console.log("Model: Deep-Fake-Detector-v2-Model");
console.log("API: Hugging Face Inference Client");
console.log("Accuracy: ~92% (Precision: 96.8% / Recall: 97.2%)");
console.log("Input Size: 224x224 RGB images");
console.log("Labels: Realism vs Deepfake");
console.log("═══════════════════════════════════════════════════════");
console.log("📝 Notes:");
console.log("• Using official Hugging Face InferenceClient SDK");
console.log("• API token required: https://huggingface.co/settings/tokens");
console.log("• First request may take 20-30s (model loading)");
console.log("═══════════════════════════════════════════════════════");