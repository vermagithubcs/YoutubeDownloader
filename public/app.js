const videoUrlEl = document.getElementById("videoUrl");
const analyzeBtn = document.getElementById("analyzeBtn");
const previewEl = document.getElementById("videoPreview");
const thumbEl = document.getElementById("thumb");
const titleEl = document.getElementById("title");
const authorEl = document.getElementById("author");
const lengthEl = document.getElementById("length");
const statusEl = document.getElementById("status");
const downloadPathEl = document.getElementById("downloadPath");
const savePathBtn = document.getElementById("savePathBtn");
const progressPanelEl = document.getElementById("progressPanel");
const progressTitleEl = document.getElementById("progressTitle");
const progressPercentEl = document.getElementById("progressPercent");
const progressBarEl = document.getElementById("progressBar");
const progressTextEl = document.getElementById("progressText");
const historyListEl = document.getElementById("historyList");
const refreshHistoryBtn = document.getElementById("refreshHistoryBtn");
const pasteBtn = document.getElementById("pasteBtn");
const clearBtn = document.getElementById("clearBtn");

const mp4QualityEl = document.getElementById("mp4Quality");
const mp3QualityEl = document.getElementById("mp3Quality");
const downloadMp4Btn = document.getElementById("downloadMp4");
const downloadMp3Btn = document.getElementById("downloadMp3");

let activePoller = null;
let isAnalyzed = false;

function setDownloadButtonsEnabled(enabled) {
  downloadMp4Btn.disabled = !enabled;
  downloadMp3Btn.disabled = !enabled;
}

function showStatus(message, type = "success") {
  statusEl.textContent = message;
  statusEl.classList.remove("hidden", "success", "error");
  statusEl.classList.add(type);
}

function setProgress(title, percent, message) {
  progressPanelEl.classList.remove("hidden");
  progressTitleEl.textContent = title;
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  progressPercentEl.textContent = `${clamped}%`;
  progressBarEl.style.width = `${clamped}%`;
  progressTextEl.textContent = message || "Working...";
}

function clearProgress() {
  if (activePoller) {
    clearInterval(activePoller);
    activePoller = null;
  }
}

function toTime(totalSeconds) {
  const secs = Number(totalSeconds || 0);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;

  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

async function analyzeUrl() {
  const url = videoUrlEl.value.trim();
  if (!url) {
    showStatus("Please paste a YouTube URL first.", "error");
    isAnalyzed = false;
    setDownloadButtonsEnabled(false);
    return;
  }

  showStatus("Analyzing video...", "success");

  try {
    const res = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || "Unable to fetch video details");
    }

    thumbEl.src = data.thumbnail || "";
    titleEl.textContent = data.title || "Unknown title";
    authorEl.textContent = `Channel: ${data.author || "Unknown"}`;
    lengthEl.textContent = `Duration: ${toTime(data.lengthSeconds)}`;
    previewEl.classList.remove("hidden");
    isAnalyzed = true;
    setDownloadButtonsEnabled(true);

    showStatus("Video ready. Choose MP4 or MP3 quality and download.", "success");
  } catch (err) {
    isAnalyzed = false;
    setDownloadButtonsEnabled(false);
    showStatus(err.message || "Failed to analyze URL", "error");
  }
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (!text || !text.trim()) {
      showStatus("Clipboard is empty.", "error");
      return;
    }

    videoUrlEl.value = text.trim();
    showStatus("Pasted URL from clipboard.", "success");
  } catch {
    showStatus("Clipboard access blocked. Paste manually in the input.", "error");
  }
}

function clearUrlInput() {
  videoUrlEl.value = "";
  previewEl.classList.add("hidden");
  isAnalyzed = false;
  setDownloadButtonsEnabled(false);
  showStatus("URL cleared.", "success");
}

async function loadSettings() {
  try {
    const res = await fetch("/api/settings");
    const data = await res.json();
    if (res.ok) {
      downloadPathEl.value = data.downloadDirectory || "";
    }
  } catch (err) {
    showStatus("Could not load current save folder.", "error");
  }
}

async function saveSettings() {
  const downloadPath = downloadPathEl.value.trim();
  if (!downloadPath) {
    showStatus("Please enter a folder path.", "error");
    return;
  }

  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ downloadPath }),
    });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || "Failed to save folder path");
    }

    downloadPathEl.value = data.downloadDirectory;
    showStatus(`Save folder updated: ${data.downloadDirectory}`, "success");
  } catch (err) {
    showStatus(err.message || "Unable to save folder path", "error");
  }
}

function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return date.toLocaleString();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderHistory(items) {
  if (!Array.isArray(items) || items.length === 0) {
    historyListEl.innerHTML = "<p>No downloads yet. Start one to see history.</p>";
    return;
  }

  historyListEl.innerHTML = items
    .map((item) => {
      const statusClass = item.status === "completed" ? "completed" : "failed";
      const safeTitle = escapeHtml(item.title);
      const safeFormat = escapeHtml(String(item.format).toUpperCase());
      const safeQuality = escapeHtml(item.quality);
      const safePath = escapeHtml(item.outputPath);
      const safeStatus = escapeHtml(item.status);
      return `
        <article class="history-item">
          <div class="title-row">${safeTitle} <span class="pill ${statusClass}">${safeStatus}</span></div>
          <p>Format: ${safeFormat} | Quality: ${safeQuality}</p>
          <p>Saved at: ${safePath}</p>
          <p>Finished: ${formatDate(item.completedAt)}</p>
        </article>
      `;
    })
    .join("");
}

async function loadHistory() {
  try {
    const res = await fetch("/api/history");
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to load history");
    }

    renderHistory(data.items || []);
  } catch (err) {
    historyListEl.innerHTML = `<p>${err.message || "Unable to load history."}</p>`;
  }
}

function pollJob(jobId, format) {
  clearProgress();
  setProgress(`Downloading ${format.toUpperCase()}`, 1, "Initializing...");

  activePoller = setInterval(async () => {
    try {
      const res = await fetch(`/api/download-status/${encodeURIComponent(jobId)}`);
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Job status not available");
      }

      setProgress(
        `${data.title} (${data.format.toUpperCase()})`,
        data.progress,
        data.progressText || "Working..."
      );

      if (data.status === "completed") {
        clearProgress();
        showStatus(`Saved successfully: ${data.outputPath}`, "success");
        loadHistory();
      }

      if (data.status === "failed") {
        clearProgress();
        showStatus(data.error || "Download failed.", "error");
        loadHistory();
      }
    } catch (err) {
      clearProgress();
      showStatus(err.message || "Lost connection to job status.", "error");
    }
  }, 1000);
}

async function startDownload(format) {
  const url = videoUrlEl.value.trim();
  if (!url) {
    showStatus("Please paste a YouTube URL first.", "error");
    return;
  }

  if (!isAnalyzed) {
    showStatus("Please click Analyze Video first.", "error");
    return;
  }

  const quality = format === "mp4" ? mp4QualityEl.value : mp3QualityEl.value;
  showStatus(`Starting ${format.toUpperCase()} download...`, "success");

  try {
    const res = await fetch("/api/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, format, quality }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Download failed");
    }

    pollJob(data.jobId, format);
    showStatus(`${format.toUpperCase()} download started...`, "success");
  } catch (err) {
    showStatus(err.message || "Failed to download", "error");
  }
}

analyzeBtn.addEventListener("click", analyzeUrl);
downloadMp4Btn.addEventListener("click", () => startDownload("mp4"));
downloadMp3Btn.addEventListener("click", () => startDownload("mp3"));
savePathBtn.addEventListener("click", saveSettings);
refreshHistoryBtn.addEventListener("click", loadHistory);
pasteBtn.addEventListener("click", pasteFromClipboard);
clearBtn.addEventListener("click", clearUrlInput);

videoUrlEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    analyzeUrl();
  }
});

loadSettings();
loadHistory();
setDownloadButtonsEnabled(false);
