console.log("Popup JS loaded");

// ── Animation helpers (UI-only, no Chrome API dependency) ──────────────────

// Slider track fill — cyan for confidence
function updateSlider(slider) {
  const min = +slider.min, max = +slider.max, val = +slider.value;
  const pct = ((val - min) / (max - min)) * 100;
  slider.style.background = `linear-gradient(90deg, var(--cyan) ${pct}%, var(--surface2) ${pct}%)`;
}

// Slider track fill — red for deepfake
function updateDeepSlider(slider) {
  const min = +slider.min, max = +slider.max, val = +slider.value;
  const pct = ((val - min) / (max - min)) * 100;
  slider.style.background = `linear-gradient(90deg, var(--red) ${pct}%, var(--surface2) ${pct}%)`;
}

// Ripple effect on every .btn click
function addRipple(e) {
  const btn = e.currentTarget;
  const rect = btn.getBoundingClientRect();
  const ripple = document.createElement('div');
  ripple.className = 'ripple-el';
  ripple.style.left = (e.clientX - rect.left) + 'px';
  ripple.style.top  = (e.clientY - rect.top)  + 'px';
  ripple.style.background = 'rgba(255,255,255,0.15)';
  btn.appendChild(ripple);
  setTimeout(() => ripple.remove(), 600);
}

// Update the animated status badge (text + colour)
function setStatus(text, colour) {
  const el = document.getElementById('status');
  if (!el) return;
  el.textContent = text;
  el.style.color  = colour || 'var(--green)';
}

// ── Main DOMContentLoaded block (original popup.js logic preserved) ─────────

document.addEventListener("DOMContentLoaded", () => {
  console.log("Popup DOM loaded!");

  const status          = document.getElementById("status");
  const btn             = document.getElementById("manualScan");
  const confidenceSlider = document.getElementById("confidenceSlider");
  const deepfakeSlider  = document.getElementById("deepfakeSlider");
  const confidenceValue = document.getElementById("confidenceValue");
  const deepfakeValue   = document.getElementById("deepfakeValue");

  if (!status || !btn || !confidenceSlider || !deepfakeSlider) {
    console.error("Popup elements missing.");
    return;
  }

  // Attach ripple to all buttons
  document.querySelectorAll('.btn').forEach(b => b.addEventListener('click', addRipple));

  // ── Sliders: initialise track fills ──────────────────────────────────────
  updateSlider(confidenceSlider);
  updateDeepSlider(deepfakeSlider);

  // Load saved slider values from Chrome storage
  chrome.storage.local.get(["confidence_min", "deepfake_threshold"], (result) => {
    const confidenceMin    = result.confidence_min    ?? 0.40;
    const deepfakeThreshold = result.deepfake_threshold ?? 0.50;

    confidenceSlider.value = confidenceMin;
    deepfakeSlider.value   = deepfakeThreshold;
    confidenceValue.textContent = confidenceMin.toFixed(2);
    deepfakeValue.textContent   = deepfakeThreshold.toFixed(2);

    // Re-paint tracks after values are set from storage
    updateSlider(confidenceSlider);
    updateDeepSlider(deepfakeSlider);
  });

  // Handle confidence slider changes
  confidenceSlider.addEventListener("input", () => {
    const value = parseFloat(confidenceSlider.value);
    confidenceValue.textContent = value.toFixed(2);
    updateSlider(confidenceSlider);                         // ← animation sync
    chrome.storage.local.set({ confidence_min: value }, () => {
      console.log("Confidence threshold saved:", value);
    });
  });

  // Handle deepfake threshold slider changes
  deepfakeSlider.addEventListener("input", () => {
    const value = parseFloat(deepfakeSlider.value);
    deepfakeValue.textContent = value.toFixed(2);
    updateDeepSlider(deepfakeSlider);                       // ← animation sync
    chrome.storage.local.set({ deepfake_threshold: value }, () => {
      console.log("Deepfake threshold saved:", value);
    });
  });

  // Show current tab info for debugging
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const url = tabs[0]?.url || "unknown";
    console.log("Current tab URL:", url);
  });

  // ── Toggle Extension Enable/Disable ────────────────────────────────────────
  const toggleBtn = document.getElementById('toggleExtension');

  // Load and display current extension state
  chrome.storage.local.get(['extension_enabled'], (result) => {
    const isEnabled = result.extension_enabled !== false; // Default to enabled
    updateToggleButton(isEnabled);
  });

  function updateToggleButton(isEnabled) {
    if (isEnabled) {
      toggleBtn.classList.add('enabled');
      toggleBtn.innerHTML = '<span class="toggle-icon">✓</span> EXTENSION ENABLED';
    } else {
      toggleBtn.classList.remove('enabled');
      toggleBtn.innerHTML = '<span class="toggle-icon">⊗</span> EXTENSION DISABLED';
    }
  }

  toggleBtn.addEventListener('click', () => {
    chrome.storage.local.get(['extension_enabled'], (result) => {
      const currentState = result.extension_enabled !== false;
      const newState = !currentState;

      chrome.storage.local.set({ extension_enabled: newState }, () => {
        console.log("Extension state changed to:", newState ? 'ENABLED' : 'DISABLED');
        updateToggleButton(newState);

        // Refresh all tabs to apply the change
        chrome.tabs.query({}, (tabs) => {
          tabs.forEach((tab) => {
            chrome.tabs.reload(tab.id);
          });
        });
      });
    });
  });

  // ── Token: Save ───────────────────────────────────────────────────────────
  document.getElementById('saveToken').addEventListener('click', () => {
    const val        = document.getElementById('hfToken').value.trim();
    const tokenStatus = document.getElementById('tokenStatus');
    if (val) {
      tokenStatus.textContent = '// TOKEN SAVED ✓';
      tokenStatus.style.color = 'var(--green)';
    } else {
      tokenStatus.textContent = '// NO TOKEN ENTERED';
      tokenStatus.style.color = 'var(--red)';
    }
  });

  // ── Token: Clear ──────────────────────────────────────────────────────────
  document.getElementById('clearToken').addEventListener('click', () => {
    document.getElementById('hfToken').value = '';
    const tokenStatus = document.getElementById('tokenStatus');
    tokenStatus.textContent = '// CLEARED';
    tokenStatus.style.color = 'var(--red)';
    setTimeout(() => {
      tokenStatus.textContent = '// NOT SET';
      tokenStatus.style.color = '';
    }, 1500);
  });

  // ── Scan button (animated UI wrapper + original Chrome logic) ─────────────
  btn.onclick = () => {
    // --- Animated scan state (UI) ---
    let dots   = 0;
    btn.innerHTML    = '◌ SCANNING…';
    btn.style.opacity = '0.8';
    setStatus('SCANNING', 'var(--cyan)');

    const scanInterval = setInterval(() => {
      dots = (dots + 1) % 4;
      btn.innerHTML = '◌ SCANNING' + '.'.repeat(dots);
    }, 300);

    function finishScan(statusText, colour) {
      clearInterval(scanInterval);
      btn.innerHTML    = '<span class="scan-icon">◈</span> SCAN PAGE';
      btn.style.opacity = '';
      setStatus(statusText || 'LOADED', colour || 'var(--green)');
    }

    // --- Original popup.js Chrome logic ---
    console.log("Scan button clicked");

    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (!tabs[0]) {
        finishScan('Error: No active tab', 'var(--red)');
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
        finishScan('Cannot scan system pages', 'var(--red)');
        console.log("Cannot inject on system page:", tab.url);
        setTimeout(() => setStatus('READY', 'var(--green)'), 2000);
        return;
      }

      // Check if it's a direct media URL (image, video, PDF)
      if (tab.url.match(/\.(jpg|jpeg|png|gif|webp|mp4|pdf|svg)$/i)) {
        finishScan('Open a webpage, not media', 'var(--red)');
        console.log("Cannot scan direct media URL:", tab.url);
        setTimeout(() => setStatus('READY', 'var(--green)'), 3000);
        return;
      }

      // Try to send message to content script
      chrome.tabs.sendMessage(
        tab.id,
        { type: "manual_scan" },
        response => {
          if (chrome.runtime.lastError) {
            const errorMsg = chrome.runtime.lastError.message;
            console.error("Error message:", errorMsg);
            console.error("Full error object:", chrome.runtime.lastError);

            // Content script not loaded — inject it manually
            if (errorMsg.includes("Receiving end does not exist")) {
              console.log("Content script not found, injecting manually...");
              setStatus('LOADING…', 'var(--cyan)');

              chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['contentscript.js']
              }).then(() => {
                console.log("Content script injected successfully");
                setStatus('SCANNER READY', 'var(--cyan)');

                // Automatically retry scan after injection
                setTimeout(() => {
                  chrome.tabs.sendMessage(tab.id, { type: "manual_scan" }, resp => {
                    console.log("Response after injection:", resp);
                    finishScan('SCAN COMPLETE', 'var(--green)');
                    setTimeout(() => setStatus('LOADED', 'var(--green)'), 2000);
                  });
                }, 1000);

              }).catch(err => {
                console.error("Injection failed:", err);
                finishScan('Cannot scan this page', 'var(--red)');
                setTimeout(() => setStatus('LOADED', 'var(--green)'), 3000);
              });

            } else {
              finishScan(`ERR: ${errorMsg.substring(0, 22)}…`, 'var(--red)');
              setTimeout(() => setStatus('LOADED', 'var(--green)'), 3000);
            }
            return;
          }

          // Success
          console.log("Response from content script:", response);
          finishScan('SCAN COMPLETE', 'var(--green)');
          setTimeout(() => setStatus('LOADED', 'var(--green)'), 2000);
        }
      );
    });
  };
});