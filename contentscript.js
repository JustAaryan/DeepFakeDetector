console.log("contentscript is loading...");
console.log("URL:", window.location.href);
console.log("Extension ID:", chrome.runtime?.id);
console.log("Document ready state:", document.readyState);

// Statistics tracking
let stats = {
    analyzed: 0,
    corsBlocked: 0,
    successful: 0,
    failed: 0,
    flagged: 0,
    noResponse: 0  // Track no-response errors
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
        console.log(`[${stats.analyzed}] Analyzing:`, el.tagName, (el.src || el.currentSrc || "").substring(0, 80));
        
        // Check if extension context is still valid
        if (!chrome.runtime?.id) {
            console.warn("Extension context invalidated - skipping");
            stats.failed++;
            return;
        }
        
        const dataUrl = await elementToBase64(el);
        
        console.log("→ Sending to background script...");
        
        // Add timeout for response
        const RESPONSE_TIMEOUT = 10000; // 10 seconds
        
        const response = await Promise.race([
            new Promise((resolve, reject) => {
                chrome.runtime.sendMessage({
                    type: "analyze_frame",
                    image: dataUrl
                }, response => {
                    // Check for errors
                    if (chrome.runtime.lastError) {
                        console.error("Message error:", chrome.runtime.lastError.message);
                        reject(new Error(chrome.runtime.lastError.message));
                        return;
                    }
                    
                    if (!response) {
                        console.error("No response from background script");
                        reject(new Error("No response"));
                        return;
                    }
                    
                    resolve(response);
                });
            }),
            new Promise((_, reject) => 
                setTimeout(() => reject(new Error("TIMEOUT: Background script not responding after 10s")), RESPONSE_TIMEOUT)
            )
        ]);

        console.log("← Analysis result received:", response);
        stats.successful++;

        // Check for errors in response
        if (response.error) {
            console.error("Analysis error:", response.error);
            stats.failed++;
            return;
        }

        // Extract scores with defaults
        const scores = response.scores || { deepfake: 0, real: 0, confidence: 0 };
        const deepfakePercent = ((scores.deepfake || 0) * 100).toFixed(1);
        const realPercent = ((scores.real || 0) * 100).toFixed(1);
        const confidence = ((scores.confidence || 0) * 100).toFixed(1);
        const processingTime = response.processingTime || "N/A";
        const prediction = response.prediction || "Unknown";
        
        // Log results
        console.log(`Vision Transformer (ViT) Results:`);
        console.log(`  Prediction: ${prediction}`);
        console.log(`  Deepfake Score: ${deepfakePercent}%`);
        console.log(`  Realism Score: ${realPercent}%`);
        console.log(`  Confidence: ${confidence}%`);
        console.log(`  Processing Time: ${processingTime}s`);

        // Check if content should be flagged
        if (response.deepfake || response.nsfw) {
            console.log("AI CONTENT DETECTED! Flagging element...");
            stats.flagged++;
            
            // Apply visual effects
            el.style.filter = "blur(20px)";
            el.style.border = "5px solid #ff0000";
            el.style.boxShadow = "0 0 20px rgba(255, 0, 0, 0.8)";
            el.setAttribute("data-ai-flagged", "true");
            
            // Create warning overlay
            const warning = document.createElement("div");
            warning.innerHTML = `
                <div style="font-size: 15px; font-weight: bold; margin-bottom: 6px;">
                    ⚠️ AI Content Detected!
                </div>
                <div style="font-size: 11px; line-height: 1.5;">
                    <strong>Deepfake:</strong> ${deepfakePercent}%<br>
                    <strong>Realism:</strong> ${realPercent}%<br>
                    <strong>Confidence:</strong> ${confidence}%<br>
                    <span style="font-size: 10px; opacity: 0.85; margin-top: 4px; display: block;">
                        ${processingTime}s | Vision Transformer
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
                pointer-events: none;
            `;
            
            // Position the warning overlay
            if (el.parentElement) {
                const parentStyle = window.getComputedStyle(el.parentElement);
                if (parentStyle.position === 'static') {
                    el.parentElement.style.position = 'relative';
                }
                el.parentElement.insertBefore(warning, el);
            }
            
            console.log("✓ Element flagged successfully");
        } else {
            console.log(`✓ VERIFIED REAL IMAGE`);
            console.log(`  Deepfake: ${deepfakePercent}% | Realism: ${realPercent}% | ${processingTime}s`);
        }
        
        console.log("Session Stats:", stats);
        
    } catch (e) {
        if (e.message.includes("CORS_BLOCKED")) {
            console.warn("Skipping CORS-protected image:", (el.src || "").substring(0, 60));
            stats.corsBlocked++;
        } else if (e.message.includes("TIMEOUT")) {
            console.error("CRITICAL: Background script timeout!");
            console.error("This means background.js is NOT responding to messages.");
            console.error("Solution: Check chrome://extensions → Inspect views: service worker");
            stats.noResponse++;
            
            // Show error notification on first timeout
            if (stats.noResponse === 1) {
                showNotification("Background script not responding! Check extension.", 8000);
            }
        } else {
            console.error("✗ Failed to analyze element:", e);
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
            
            console.log("  Element dimensions:", width, "x", height);
            
            if (!width || !height) {
                reject(new Error("Element has no dimensions"));
                return;
            }
            
            // Limit size for performance
            const maxDim = 800;
            let canvasWidth = width;
            let canvasHeight = height;
            
            if (width > maxDim || height > maxDim) {
                const scale = maxDim / Math.max(width, height);
                canvasWidth = Math.floor(width * scale);
                canvasHeight = Math.floor(height * scale);
            }
            
            canvas.width = canvasWidth;
            canvas.height = canvasHeight;

            const ctx = canvas.getContext("2d");
            
            // Try to draw - this will fail for CORS-protected images
            try {
                ctx.drawImage(el, 0, 0, canvasWidth, canvasHeight);
                
                // Try to export - this will fail if canvas is tainted
                const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
                const base64Only = dataUrl.split(',')[1];
                
                console.log("  ✓ Base64 conversion successful, length:", base64Only.length, "chars");
                resolve(base64Only);
            } catch (securityError) {
                console.warn("  CORS blocked - cannot access image data:", el.src);
                reject(new Error("CORS_BLOCKED: " + securityError.message));
            }
        } catch (e) {
            console.error("  ✗ Canvas error:", e);
            reject(e);
        }
    });
}

// Listen for messages from popup
console.log("Setting up message listener...");
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    console.log("Message received in content script:", msg);

    if (msg.type === "manual_scan") {
        console.log("Manual scan triggered from popup!");
        
        // Show on-page notification
        showNotification("Scanning images for deepfakes...");
        
        // Respond immediately
        sendResponse({ 
            status: "scan_started", 
            timestamp: Date.now(),
            message: "Content script is working!" 
        });
        
        // Start the scan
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
console.log("Message listener registered");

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
    console.log("Watching for media elements...");
    const media = document.querySelectorAll("img, video");
    console.log(`Found ${media.length} media elements on page`);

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
    
    console.log(`Processing ${scannedCount} new elements`);
    console.log(`Skipped ${skippedCount} already-scanned elements`);
}

// Initial scan with delay
console.log("Scheduling initial scan in 2 seconds...");
setTimeout(() => {
    console.log("Running initial scan");
    watchMedia();
}, 2000);

// Periodic scan for dynamically loaded content
console.log("Setting up periodic scan (every 5 seconds)");
setInterval(() => {
    console.log("Periodic scan triggered");
    watchMedia();
}, 5000);

console.log("Content script fully loaded and ready!");

// TEST BACKGROUND CONNECTION
console.log("========================================");
console.log("🏓 TESTING BACKGROUND CONNECTION...");
console.log("========================================");
chrome.runtime.sendMessage({ type: "ping" }, response => {
    if (chrome.runtime.lastError) {
        console.error("❌❌❌ BACKGROUND SCRIPT NOT RESPONDING! ❌❌❌");
        console.error("Error:", chrome.runtime.lastError.message);
        console.error("");
        console.error("CRITICAL ISSUE DETECTED:");
        console.error("The background script (background.js) is not loaded or not responding.");
        console.error("");
        console.error("TO FIX:");
        console.error("1. Open chrome://extensions");
        console.error("2. Find 'Manifest V3 AI Filter'");
        console.error("3. Look for 'Inspect views: service worker' link");
        console.error("4. If link is missing → background.js failed to load");
        console.error("5. Click the link to see background console and check for errors");
        console.error("6. Make sure you're using the CDN version of background.js");
        console.error("");
        showNotification("⚠️ Background script error! Extension won't work. Check console.", 10000);
    } else if (response && response.status === "pong") {
        console.log("✅✅✅ BACKGROUND SCRIPT CONNECTED! ✅✅✅");
        console.log("Response:", response);
        console.log("Extension is ready to analyze images!");
    } else {
        console.error("❌ Unexpected response from background:", response);
    }
});
console.log("========================================");