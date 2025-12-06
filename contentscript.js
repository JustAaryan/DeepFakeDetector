console.log("Content script loaded at", window.location.href);

// Send image/video frames to background for analysis
async function analyzeMediaElement(el) {
    try {
        const dataUrl = await elementToBase64(el);
        
        chrome.runtime.sendMessage({
            type: "analyze_frame",
            image: dataUrl
        }, response => {
            if (!response) return;

            if (response.deepfake || response.nsfw) {
                el.style.filter = "blur(20px)";
                el.setAttribute("data-ai-flagged", "true");
            }
        });

    } catch (e) {
        console.error("Failed to analyze element:", e);
    }
}

// Convert element (img/video) to base64 image
function elementToBase64(el) {
    return new Promise(resolve => {
        const canvas = document.createElement("canvas");
        canvas.width = el.width;
        canvas.height = el.height;

        const ctx = canvas.getContext("2d");

        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg"));
    });
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    console.log("Message received in content script:", msg);

    if (msg.action === "scan_page") {
        console.log("📡 Scan triggered from popup!");
        sendResponse({ status: "received" });
    }

    return true; // keep channel open
});

// Observe images & videos
function watchMedia() {
    const media = document.querySelectorAll("img, video");

    media.forEach(el => {
        if (!el.getAttribute("data-ai-scanned")) {
            el.setAttribute("data-ai-scanned", "true");

            // Analyze static images only
            if (el.tagName === "IMG") analyzeMediaElement(el);

            // For videos, analyze first frame
            if (el.tagName === "VIDEO") {
                el.addEventListener("loadeddata", () => analyzeMediaElement(el));
            }
        }
    });
}

setInterval(watchMedia, 3000);
