# 🛡️ VisionGuard – AI/Deepfake Image Detector (Browser Extension)
 
A Chrome/Edge extension that scans the images on any web page with a **Vision Transformer (ViT)** model, then flags likely AI-generated or deepfake images with a red overlay showing the deepfake score, realism score and confidence.
 
[📥 Download Extension](https://github.com/JustAaryan/DeepFakeDetector/releases).

 
 
> Built as my first AI **project**. [Built with teammates: Anukul Pokhrel and Diwash Bhattarai].
 
---
 
## ✨ Features
 
- 🔍 **Automatic page scanning**: finds images on the page, including ones loaded later while you scroll, using a `MutationObserver`
- 🖱️ **Scan Page button** to analyse the current page on demand
- 🚩 **Visual flagging**: flagged images get a red blurred overlay with the deepfake %, realism %, confidence, inference time and model name
- 🎚️ **Adjustable thresholds**: separate **Confidence** and **Deepfake** sliders (default 0.80) to tune sensitivity
- ⏯️ **Enable / disable** toggle from the popup
- 🧠 **Result caching** so already-scanned images are skipped
- 📊 **Session statistics** for images scanned and flagged
- 🌐 Works on regular web pages and feeds, including social media and e-commerce sites [list the sites you tested, e.g. Instagram, Facebook, Amazon,it is applicable to all the different types of websites , some images which are ignored are mostly blocked by CORS policy.]
 
## 📸 Screenshots
 
<table>
  <tr>
    <td align="center"><img src="assets/popup-ui.png" width="260"><br><sub>Extension popup: status, scan and thresholds</sub></td>
    <td align="center"><img src="assets/detection-result.png" width="520"><br><sub>Flagged images with scores</sub></td>
  </tr>
</table>
 
<details>
<summary>🔧 Under the hood: console log</summary>
 
![Console log](assets/console-log.png)
 
</details>
 
## 🧠 Model Details
 
| Item | Details |
|------|---------|
| Architecture | Vision Transformer (**ViT-Base, patch 16, 224×224 input**), 196 patches per image |
| Base model | [Deepfake Detector V2 by prithivMLmods](https://huggingface.co/prithivMLmods) on `google/vit-base-patch16-224-in21k` [confirm exact model link] |
| Task | Binary classification: **Realism** vs **Deepfake** |
| Training data | ~140,000 real and fake face images [confirm: 140K vs 90K], held-out test split of 20,000 images |
| Fine-tuning | Hugging Face `Trainer` on Google Colab (T4 GPU), AdamW, learning rate 1e-6, early stopping |
| Augmentation | Random rotation, sharpness adjustment, resize and crop |
| Deployment format | [TensorFlow.js / ONNX], quantized [~12.7 MB, confirm actual file size] |
| Inference time | ≈ [0.5 s per image on my machine; ~2.1 s average across tested pages, confirm] |
 
### Results
 
| Metric | Real | Fake |
|--------|------|------|
| Precision | 99.73% | 99.77% |
| Recall | 99.77% | 99.73% |
| F1-score | 99.75% | 99.75% |
 
**Overall accuracy: 99.75%** on the held-out test split (20,000 images: 9,977 + 9,973 correct, 50 misclassified).
 
<table>
  <tr>
    <td align="center"><img src="assets/confusion-matrix.png" width="300"><br><sub>Confusion matrix</sub></td>
    <td align="center"><img src="assets/metrics.png" width="400"><br><sub>Performance metrics</sub></td>
    <td align="center"><img src="assets/training.png" width="450"><br><sub>Training curves</sub></td>
  </tr>
</table>
 
> **Honest note:** these scores are measured on images from the same dataset as the training data. On images from the wild (compressed, low-resolution, or made by newer generators) accuracy is lower. See [Limitations](#-limitations). [In real-world tests across websites I measured about 92%, confirm and explain how this was measured.Like a deepfake detection test from Northwestern Kellog,the extension flagged 12 out of 14 images among which 10 were correct.]
 
## 🏗 How It Works
 
```
Web page ──► Content script ──► Preprocessing ──► Service worker ──► Result overlay
 (images)   (MutationObserver)  (resize 224×224,   (ViT model        (label, score,
                                 normalize, tensor)  inference)       time) + popup stats
```
 
1. The **content script** detects images on the page and watches for new ones.
2. Each image is validated, resized to 224×224, normalized and converted to a tensor.
3. The **background service worker** runs the ViT model and returns a label and confidence.
4. If the score passes your thresholds, the content script **overlays a warning** on the image.
 
[Privacy: write ONE accurate sentence here. If all inference runs locally in the browser, say "Images are analysed locally and are never uploaded." If the extension calls the Hugging Face Inference API, say so, and explain that images are sent to Hugging Face for analysis.]
 
## 🛠 Tech Stack
 
| Layer | Technology |
|-------|------------|
| Extension | Manifest V3, JavaScript, HTML, CSS |
| Inference | [TensorFlow.js (WebGL) / ONNX Runtime Web] |
| Model training | Python, TensorFlow 2.15, Hugging Face Transformers, Google Colab |
| Testing | Chrome DevTools, local testbench page, Jest |
 
## 🚀 Installation
 
1. **Download** the latest release zip from [Releases]() and unzip it, or clone the repo:
```bash
git clone https://github.com/JustAaryan/DeepFakeDetector.git
```
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the extension folder.
5. [If your extension needs it: open the popup and paste a Hugging Face access token, then click Save.]
6. Open any page with images and click **Scan Page**.
7.There is also 140K parameters trained model included which is included and ready to run.[Releases](https://github.com/JustAaryan/DeepFakeDetector/releases)
> 🔒 Never commit API tokens to this repository.
 
## ⚠️ Limitations
 
- Accuracy drops on images **outside the training distribution**, such as heavily compressed images, low-resolution thumbnails and images from newer generators.
- Works on **static images only**. Video deepfake detection is not supported yet.
- It gives a probability, not proof. Treat results as a signal, not a verdict.
- Large pages with many images can use noticeable CPU while scanning.
 
## 🧪 Testing
 
Tested for image detection on static and dynamically loaded pages, content-script injection, the visual overlay, and the threshold sliders.
 
## 🔮 Future Improvements
 
- Video and GIF deepfake detection
- Wider training data from newer generators (diffusion models)
- Smaller, faster distilled model
- Firefox and Safari support
- Per-image "why flagged" explanations (attention heatmaps)
 
## 👤 Author
 
**JustAaryan**
[LinkedIn]([LINKEDIN_URL]) · [Email](mailto:[EMAIL]) · [Portfolio]([PORTFOLIO_URL])
 
