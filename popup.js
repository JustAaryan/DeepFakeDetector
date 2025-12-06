console.log("Popup JS loaded");
document.addEventListener("DOMContentLoaded", () => {
    console.log("Popup loaded!");

    const status = document.getElementById("status");
    const btn = document.getElementById("manualScan");

    if (!status || !btn) {
        console.error("Popup elements missing.");
        return;
    }

    btn.onclick = () => {
        status.textContent = "Scanning...";

        chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
            chrome.tabs.sendMessage(
                tabs[0].id,
                { type: "manual_scan" },
                () => (status.textContent = "Scan triggered!")
            );
        });
    };
});
