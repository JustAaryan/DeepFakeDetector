//Hive Moderation credentials
const ACCESS_KEY = "H211SgrB8qhKkBrf";
const SECRET_KEY = "55Q9XtU5N5XiqmxpjrsAcA==";

// Hive API endpoint
const HIVE_URL = "https://api.thehive.ai/api/v2/task/sync";

// Listen for requests from content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "analyze_frame") {
        sendToHive(msg.image).then(result => {
            sendResponse(result);
        });
        return true;
    }
});


// HMAC SHA256 using Web Crypto (built-in)
async function signString(secret, message) {
    const encoder = new TextEncoder();
    const keyData = encoder.encode(secret);
    const msgData = encoder.encode(message);

    const cryptoKey = await crypto.subtle.importKey(
        "raw",
        keyData,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
    );

    const signature = await crypto.subtle.sign("HMAC", cryptoKey, msgData);
    return btoa(String.fromCharCode(...new Uint8Array(signature)));
}


// Main API Call
async function sendToHive(base64Image) {
    try {
        const timestamp = Math.floor(Date.now() / 1000).toString();

        // Canonical string for signing
        const stringToSign = ACCESS_KEY + timestamp;
        const signature = await signString(SECRET_KEY, stringToSign);

        const body = {
            image: base64Image,
            models: ["deepfake", "nsfw"],
        };

        const response = await fetch(HIVE_URL, {
            method: "POST",
            headers: {
                "X-ACCESS-KEY": ACCESS_KEY,
                "X-ACCESS-SIGNATURE": signature,
                "X-ACCESS-TIMESTAMP": timestamp,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });

        const data = await response.json();

        let deepfakeScore = 0;
        let nsfwScore = 0;

        if (data.status === "success") {
            deepfakeScore = data.output[0].deepfake.score;
            nsfwScore = data.output[0].nsfw.score;
        }

        return {
            deepfake: deepfakeScore > 0.50,
            nsfw: nsfwScore > 0.50,
            raw: data
        };

    } catch (err) {
        console.error("Hive API error:", err);
        return { deepfake: false, nsfw: false };
    }
}
