console.log("🟢🟢🟢 CONTENT SCRIPT STARTING 🟢🟢🟢");
console.log("URL:", window.location.href);
console.log("Extension ID:", chrome.runtime?.id);
console.log("Document ready state:", document.readyState);

// Statistics tracking
let stats = {
    analyzed: 0,
    corsBlocked: 0,
    successful: 0,
    failed: 0,
    flagged: 0
};

// Test if chrome APIs are available
try {
    console.log("Chrome runtime available:", !!chrome.runtime);
    console.log("Chrome tabs available:", !!chrome.tabs);
} catch (e) {
    console.error("Chrome API error:", e);
}

// Send image/video frames to background for analysis
async function analyzeMediaElement(el) {
    stats.analyzed++;
    
    try {
        console.log("🔍 Analyzing element:", el.tagName, (el.src || el.currentSrc || "").substring(0, 80));
        
        // Check if extension context is still valid
        if (!chrome.runtime?.id) {
            console.warn("⚠️ Extension context invalidated - skipping");
            stats.failed++;
            return;
        }
        
        const dataUrl = await elementToBase64(el);
        
        console.log("📤 Sending to background script...");
        chrome.runtime.sendMessage({
            type: "analyze_frame",
            image: dataUrl
        }, response => {
            // Check if extension context is still valid
            if (!chrome.runtime?.id) {
                console.warn("⚠️ Extension context invalidated during response");
                stats.failed++;
                return;
            }
            
            if (chrome.runtime.lastError) {
                console.error("❌ Message error:", chrome.runtime.lastError.message);
                stats.failed++;
                return;
            }
            
            if (!response) {
                console.error("❌ No response from background script");
                stats.failed++;
                return;
            }

            console.log("✅ Analysis result:", response);
            stats.successful++;

            // Check for errors
            if (response.error) {
                console.error("❌ Analysis error:", response.error);
                stats.failed++;
                return;
            }

            // Display detailed results
            const deepfakePercent = ((response.scores?.deepfake || 0) * 100).toFixed(1);
            const realPercent = ((response.scores?.real || 0) * 100).toFixed(1);
            const confidence = ((response.scores?.confidence || 0) * 100).toFixed(1);
            const processingTime = response.processingTime || "N/A";
            const prediction = response.prediction || "Unknown";
            
            console.log(`📊 Vision Transformer (ViT) Results:`);
            console.log(`   🎯 Prediction: ${prediction}`);
            console.log(`   🔴 Deepfake Score: ${deepfakePercent}%`);
            console.log(`   🟢 Realism Score: ${realPercent}%`);
            console.log(`   📈 Confidence: ${confidence}%`);
            console.log(`   ⏱️  Processing Time: ${processingTime}s`);

            if (response.deepfake || response.nsfw) {
                console.log("🚨🚨🚨 DEEPFAKE DETECTED! 🚨🚨🚨");
                stats.flagged++;
                
                el.style.filter = "blur(20px)";
                el.style.border = "5px solid #ff0000";
                el.style.boxShadow = "0 0 20px rgba(255, 0, 0, 0.8)";
                el.setAttribute("data-ai-flagged", "true");
                
                // Add warning overlay with detailed info
                const warning = document.createElement("div");
                warning.innerHTML = `
                    <div style="font-size: 15px; font-weight: bold; margin-bottom: 6px;">
                        🚨 DEEPFAKE DETECTED
                    </div>
                    <div style="font-size: 11px; line-height: 1.5;">
                        <strong>Deepfake:</strong> ${deepfakePercent}%<br>
                        <strong>Realism:</strong> ${realPercent}%<br>
                        <strong>Confidence:</strong> ${confidence}%<br>
                        <span style="font-size: 10px; opacity: 0.85; margin-top: 4px; display: block;">
                            ⏱️ ${processingTime}s | Vision Transformer
                        </span>
                    </div>
                `;
                warning.style.cssText = `
                    position: absolute;
                    top: 5px;
                    left: 5px;
                    right: 5px;
                    background: linear-gradient(135deg, #ff0000 0%, #dc0000 100%);
                    color: white;
                    padding: 12px;
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
                    z-index: 999999;
                    border-radius: 8px;
                    box-shadow: 0 6px 20px rgba(255, 0, 0, 0.4);
                    backdrop-filter: blur(10px);
                    border: 2px solid rgba(255, 255, 255, 0.3);
                `;
                
                // Wrap element if needed
                if (el.parentElement) {
                    if (el.parentElement.style.position !== "relative" && el.parentElement.style.position !== "absolute") {
                        el.parentElement.style.position = "relative";
                    }
                    el.parentElement.insertBefore(warning, el);
                }
            } else {
                console.log(`✅ VERIFIED REAL IMAGE`);
                console.log(`   Deepfake: ${deepfakePercent}% | Realism: ${realPercent}% | ${processingTime}s`);
            }
            
            console.log("📊 Session Stats:", stats);
        });

    } catch (e) {
        if (e.message.includes("CORS_BLOCKED")) {
            console.warn("⚠️ Skipping CORS-protected image:", (el.src || "").substring(0, 60));
            stats.corsBlocked++;
        } else {
            console.error("❌ Failed to analyze element:", e);
            stats.failed++;
        }
    }
}

// Convert element (img/video) to base64 image
function elementToBase64(el) {
    return new Promise((resolve, reject) => {
        try {
            const canvas = document.createElement("canvas");
            
            // Get actual dimensions
            const width = el.naturalWidth || el.videoWidth || el.width;
            const height = el.naturalHeight || el.videoHeight || el.height;
            
            console.log("Element dimensions:", width, "x", height);
            
            if (!width || !height) {
                reject(new Error("Element has no dimensions"));
                return;
            }
            
            canvas.width = Math.min(width, 800);
            canvas.height = Math.min(height, 800);

            const ctx = canvas.getContext("2d");
            
            // Try to draw - this will fail for CORS-protected images
            try {
                ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
                
                // Try to export - this will fail if canvas is tainted
                const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
                const base64Only = dataUrl.split(',')[1];
                
                console.log("✅ Base64 conversion successful, length:", base64Only.length, "chars");
                resolve(base64Only);
            } catch (securityError) {
                console.warn("⚠️ CORS blocked - trying fetch method for:", el.src);
                
                // Alternative: Try to fetch the image through background script
                // This won't work for all images, but worth trying
                reject(new Error("CORS_BLOCKED: " + securityError.message));
            }
        } catch (e) {
            console.error("Canvas error:", e);
            reject(e);
        }
    });
}

// Listen for messages from popup
console.log("🎧 Setting up message listener...");
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    console.log("📨 Message received in content script:", msg);

    if (msg.type === "manual_scan") {
        console.log("📡 Manual scan triggered from popup!");
        
        // Show on-page notification
        showNotification("🔍 Scanning images for deepfakes...");
        
        // TEST: Just respond immediately without scanning
        sendResponse({ 
            status: "scan_started", 
            timestamp: Date.now(),
            message: "Content script is working!" 
        });
        
        // Then do the actual scan
        setTimeout(() => {
            watchMedia();
            // Update notification after scan starts
            setTimeout(() => {
                const message = `Analyzing ${stats.analyzed} images. Check console (F12) for details.`;
                showNotification(message, 3000);
            }, 2000);
        }, 100);
    }

    return true; // Keep channel open
});
console.log("✅ Message listener registered");

// Show on-page notification
function showNotification(message, duration = 5000) {
    // Remove existing notification
    const existing = document.getElementById('deepfake-detector-notification');
    if (existing) existing.remove();
    
    const notification = document.createElement('div');
    notification.id = 'deepfake-detector-notification';
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        color: white;
        padding: 15px 20px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        z-index: 999999;
        font-family: Arial, sans-serif;
        font-size: 14px;
        font-weight: 500;
        animation: slideIn 0.3s ease-out;
    `;
    
    // Add animation
    const style = document.createElement('style');
    style.textContent = `
        @keyframes slideIn {
            from { transform: translateX(400px); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
        }
    `;
    document.head.appendChild(style);
    
    document.body.appendChild(notification);
    
    setTimeout(() => {
        notification.style.transition = 'opacity 0.3s';
        notification.style.opacity = '0';
        setTimeout(() => notification.remove(), 300);
    }, duration);
}

// Observe images & videos
function watchMedia() {
    console.log("👀 Watching for media elements...");
    const media = document.querySelectorAll("img, video");
    console.log(`📊 Found ${media.length} media elements on page`);

    let scannedCount = 0;
    let skippedCount = 0;
    
    media.forEach((el, index) => {
        const alreadyScanned = el.getAttribute("data-ai-scanned");
        
        if (!alreadyScanned) {
            el.setAttribute("data-ai-scanned", "true");
            scannedCount++;

            console.log(`[${index + 1}/${media.length}] Processing:`, el.tagName, (el.src || el.currentSrc || "no-src").substring(0, 80));

            // Set crossOrigin for CORS
            if (el.tagName === "IMG" && !el.crossOrigin) {
                el.crossOrigin = "anonymous";
                console.log("  → Set crossOrigin");
            }

            // Analyze static images
            if (el.tagName === "IMG") {
                if (el.complete && el.naturalWidth > 0) {
                    console.log("  → Image ready, analyzing now");
                    analyzeMediaElement(el);
                } else {
                    console.log("  → Image not loaded yet, waiting for load event...");
                    el.onload = () => {
                        console.log("  → Image loaded, analyzing");
                        analyzeMediaElement(el);
                    };
                    el.onerror = () => {
                        console.log("  → Image failed to load");
                    };
                }
            }

            // For videos, analyze when ready
            if (el.tagName === "VIDEO") {
                if (el.readyState >= 2) {
                    console.log("  → Video ready, analyzing now");
                    analyzeMediaElement(el);
                } else {
                    console.log("  → Video not ready, waiting for loadeddata event...");
                    el.addEventListener("loadeddata", () => {
                        console.log("  → Video loaded, analyzing");
                        analyzeMediaElement(el);
                    }, { once: true });
                }
            }
        } else {
            skippedCount++;
        }
    });
    
    console.log(`✅ Processing ${scannedCount} new elements`);
    console.log(`⏭️  Skipped ${skippedCount} already-scanned elements`);
}


// Initial scan with delay
console.log("⏱️ Scheduling initial scan in 2 seconds...");
setTimeout(() => {
    console.log("🚀 Running initial scan");
    watchMedia();
}, 2000);

// Periodic scan for dynamically loaded content
console.log("⏱️ Setting up periodic scan (every 5 seconds)");
setInterval(() => {
    console.log("🔄 Periodic scan triggered");
    watchMedia();
}, 5000);

console.log("🟢 Content script fully loaded and ready!");
console.log("==================================================");