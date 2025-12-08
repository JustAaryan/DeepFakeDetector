console.log("Popup JS loaded");

document.addEventListener("DOMContentLoaded", () => {
    console.log("Popup DOM loaded!");

    const status = document.getElementById("status");
    const btn = document.getElementById("manualScan");
    const hfTokenInput = document.getElementById('hfToken');
    const saveTokenBtn = document.getElementById('saveToken');
    const clearTokenBtn = document.getElementById('clearToken');
    const tokenStatus = document.getElementById('tokenStatus');

    if (!status || !btn) {
        console.error("Popup elements missing.");
        return;
    }

    // Load stored token and show status
    try {
        chrome.storage.local.get(['HF_API_TOKEN'], result => {
            const t = result?.HF_API_TOKEN || '';
            if (hfTokenInput) hfTokenInput.value = t;
            if (tokenStatus) tokenStatus.textContent = t ? 'Set' : 'Not set';
        });
    } catch (e) {
        console.warn('Storage get failed', e);
    }

    // Save token handler
    if (saveTokenBtn && hfTokenInput) {
        saveTokenBtn.onclick = () => {
            const token = hfTokenInput.value.trim();
            chrome.storage.local.set({ HF_API_TOKEN: token }, () => {
                console.log('Token saved');
                if (tokenStatus) tokenStatus.textContent = token ? 'Set' : 'Not set';
            });
        };
    }

    // Clear token handler
    if (clearTokenBtn) {
        clearTokenBtn.onclick = () => {
            chrome.storage.local.remove(['HF_API_TOKEN'], () => {
                if (hfTokenInput) hfTokenInput.value = '';
                if (tokenStatus) tokenStatus.textContent = 'Not set';
                console.log('Token cleared');
            });
        };
    }

    // Show current tab info for debugging
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
        const url = tabs[0]?.url || "unknown";
        console.log("Current tab URL:", url);
    });

    btn.onclick = () => {
        status.textContent = "Scanning page...";
        console.log("Scan button clicked");

        chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
            if (!tabs[0]) {
                status.textContent = "Error: No active tab";
                return;
            }

            const tab = tabs[0];
            console.log("Attempting to scan tab:", tab.id, tab.url);
            
            // Check if we can inject on this page
            if (tab.url.startsWith('chrome://') || 
                tab.url.startsWith('chrome-extension://') ||
                tab.url.startsWith('edge://') || 
                tab.url.startsWith('about:') ||
                tab.url.includes('chrome.google.com/webstore')) {
                status.textContent = "Cannot scan system pages";
                console.log("Cannot inject on system page:", tab.url);
                setTimeout(() => status.textContent = "Ready", 2000);
                return;
            }

            // Check if it's a direct media URL (image, video, PDF)
            if (tab.url.match(/\.(jpg|jpeg|png|gif|webp|mp4|pdf|svg)$/i)) {
                status.textContent = "Open a webpage, not direct media";
                console.log("Cannot scan direct media URL:", tab.url);
                setTimeout(() => status.textContent = "Ready", 3000);
                return;
            }

            // Try to send message to content script
            chrome.tabs.sendMessage(
                tab.id,
                { type: "manual_scan" },
                response => {
                    // Check for errors
                    if (chrome.runtime.lastError) {
                        const errorMsg = chrome.runtime.lastError.message;
                        console.error("Error message:", errorMsg);
                        console.error("Full error object:", chrome.runtime.lastError);
                        
                        // Content script not loaded - try to inject it manually
                        if (errorMsg.includes("Receiving end does not exist")) {
                            console.log("Content script not found, injecting manually...");
                            status.textContent = "Loading scanner...";
                            
                            chrome.scripting.executeScript({
                                target: { tabId: tab.id },
                                files: ['contentscript.js']
                            }).then(() => {
                                console.log("Content script injected successfully");
                                status.textContent = "Scanner loaded! Click again.";
                                
                                // Automatically try scanning again after injection
                                setTimeout(() => {
                                    chrome.tabs.sendMessage(tab.id, { type: "manual_scan" }, resp => {
                                        console.log("Response after injection:", resp);
                                        status.textContent = "Scan completed!";
                                        setTimeout(() => status.textContent = "Ready", 2000);
                                    });
                                }, 1000);
                                
                            }).catch(err => {
                                console.error("Injection failed:", err);
                                status.textContent = "Cannot scan this page";
                                setTimeout(() => status.textContent = "Ready", 3000);
                            });
                        } else {
                            status.textContent = `Error: ${errorMsg.substring(0, 30)}...`;
                            setTimeout(() => status.textContent = "Ready", 3000);
                        }
                        return;
                    }
                    
                    // Success!
                    console.log("Response from content script:", response);
                    status.textContent = "Scan completed!";
                    
                    setTimeout(() => {
                        status.textContent = "Ready";
                    }, 2000);
                }
            );
        });
    };
});