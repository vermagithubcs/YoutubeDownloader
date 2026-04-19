const express = require("express");
const cors = require("cors");
const fs = require("fs");
const os = require("os");
const path = require("path");
const ffmpegPath = require("ffmpeg-static");
const sanitize = require("sanitize-filename");
const YTDlpWrap = require("yt-dlp-wrap").default;

const app = express();
const PORT = process.env.PORT || 3000;
const ytDlpBinaryPath = path.join(__dirname, "bin", "yt-dlp.exe");
const settingsFilePath = path.join(__dirname, "data", "settings.json");
let ytDlpWrap;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const defaultDownloadsDir = path.join(os.homedir(), "Downloads", "YtDownloader");
let downloadDirectory = defaultDownloadsDir;
if (!fs.existsSync(downloadDirectory)) {
  fs.mkdirSync(downloadDirectory, { recursive: true });
}

function persistSettings() {
  fs.mkdirSync(path.dirname(settingsFilePath), { recursive: true });
  fs.writeFileSync(
    settingsFilePath,
    JSON.stringify({ downloadDirectory }, null, 2),
    "utf8"
  );
}

function loadPersistedSettings() {
  if (!fs.existsSync(settingsFilePath)) {
    return;
  }

  try {
    const raw = fs.readFileSync(settingsFilePath, "utf8");
    const parsed = JSON.parse(raw);

    if (typeof parsed.downloadDirectory === "string" && parsed.downloadDirectory.trim()) {
      const resolved = path.resolve(parsed.downloadDirectory.trim());
      fs.mkdirSync(resolved, { recursive: true });
      downloadDirectory = resolved;
    }
  } catch (error) {
    console.error("Failed to load settings file:", error.message || error);
  }
}

const jobs = new Map();
const history = [];

const qualityMap = {
  "360p": "bv*[height<=360][ext=mp4]+ba[ext=m4a]/b[height<=360][ext=mp4]/best[height<=360]",
  "480p": "bv*[height<=480][ext=mp4]+ba[ext=m4a]/b[height<=480][ext=mp4]/best[height<=480]",
  "720p": "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/best[height<=720]",
  highest: "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/best",
};

function safeTitle(title) {
  return sanitize(title).slice(0, 120) || `video_${Date.now()}`;
}

function isValidYouTubeUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function parsePercent(line) {
  const match = String(line || "").match(/(\d+(?:\.\d+)?)%/);
  if (!match) return null;
  return Math.max(0, Math.min(100, Math.floor(Number(match[1]))));
}

async function ensureYtDlpBinary() {
  if (fs.existsSync(ytDlpBinaryPath)) {
    return;
  }

  fs.mkdirSync(path.dirname(ytDlpBinaryPath), { recursive: true });
  await YTDlpWrap.downloadFromGithub(ytDlpBinaryPath, undefined, "win32");
}

function createJob({ title, format, quality, outputPath }) {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const job = {
    id,
    title,
    format,
    quality,
    outputPath,
    status: "queued",
    progress: 0,
    progressText: "Waiting in queue",
    error: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  jobs.set(id, job);
  return job;
}

function updateJob(job, patch) {
  const updated = {
    ...job,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  jobs.set(job.id, updated);
  return updated;
}

function pushHistory(job, state) {
  history.unshift({
    id: job.id,
    title: job.title,
    format: job.format,
    quality: job.quality,
    outputPath: job.outputPath,
    status: state,
    createdAt: job.createdAt,
    completedAt: new Date().toISOString(),
  });

  if (history.length > 40) {
    history.pop();
  }
}

function getInfoViaYtDlp(url) {
  return ytDlpWrap.getVideoInfo(url);
}

function startDownloadJob({ url, format, quality, outputTemplate, outputPath, job }) {
  const args = [url, "--newline", "--no-playlist", "--no-warnings", "--force-overwrites", "-o", outputTemplate];

  if (ffmpegPath) {
    args.push("--ffmpeg-location", ffmpegPath);
  }

  if (format === "mp4") {
    const selector = qualityMap[quality] || qualityMap.highest;
    args.push("-f", selector, "--merge-output-format", "mp4");
  } else {
    const bitrate = ["128", "192", "320"].includes(String(quality)) ? String(quality) : "192";
    const audioQuality = `${bitrate}K`;
    args.push(
      "-f",
      "bestaudio/best",
      "-x",
      "--audio-format",
      "mp3",
      "--audio-quality",
      audioQuality
    );
  }

  const proc = ytDlpWrap.exec(args, { windowsHide: true });
  let failed = false;
  let errorText = "";

  updateJob(job, {
    status: "downloading",
    progress: 2,
    progressText: `Starting ${format.toUpperCase()} download`,
  });

  proc.on("progress", (progress) => {
    if (failed) return;
    job = updateJob(job, {
      status: "downloading",
      progress: Math.min(99, Math.max(2, Math.floor(Number(progress.percent) || 2))),
      progressText: `Downloading: ${progress.percent || "0"}% ${progress.currentSpeed || ""}`.trim(),
    });
  });

  proc.on("ytDlpEvent", (eventType, eventData) => {
    if (failed) return;
    const combined = `${eventType || ""} ${eventData || ""}`.trim();
    const maybePercent = parsePercent(combined);

    if (maybePercent !== null) {
      job = updateJob(job, {
        status: "downloading",
        progress: Math.min(99, Math.max(2, maybePercent)),
        progressText: combined,
      });
      return;
    }

    if (eventType === "Merger" || eventType === "ExtractAudio") {
      job = updateJob(job, {
        status: "converting",
        progress: Math.max(job.progress, 90),
        progressText: combined,
      });
    }
  });

  proc.on("error", (error) => {
    if (failed) return;
    failed = true;
    errorText += `${error.message || String(error)}\n`;
    console.error(error);

    job = updateJob(job, {
      status: "failed",
      error: "Failed to start yt-dlp process",
      progressText: "Download failed",
    });
    pushHistory(job, "failed");

    if (fs.existsSync(outputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
  });

  proc.on("close", (code) => {
    if (failed) return;

    if (code === 0) {
      job = updateJob(job, {
        status: "completed",
        progress: 100,
        progressText: `${format.toUpperCase()} download complete`,
      });
      pushHistory(job, "completed");
      return;
    }

    failed = true;
    console.error(errorText || `yt-dlp exited with code ${code}`);
    job = updateJob(job, {
      status: "failed",
      error: "Download failed in yt-dlp process",
      progressText: "Download failed",
    });
    pushHistory(job, "failed");

    if (fs.existsSync(outputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
  });
}

app.get("/api/settings", (req, res) => {
  res.json({
    downloadDirectory,
    defaultDownloadsDir,
  });
});

app.post("/api/settings", (req, res) => {
  try {
    const { downloadPath } = req.body;
    if (!downloadPath || typeof downloadPath !== "string") {
      return res.status(400).json({ error: "Please provide a valid folder path." });
    }

    const resolved = path.resolve(downloadPath.trim());
    fs.mkdirSync(resolved, { recursive: true });
    downloadDirectory = resolved;
    persistSettings();

    return res.json({ success: true, downloadDirectory });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Unable to set download folder." });
  }
});

app.get("/api/history", (req, res) => {
  res.json({ items: history });
});

app.get("/api/download-status/:jobId", (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: "Job not found" });
  }

  return res.json({
    id: job.id,
    status: job.status,
    progress: job.progress,
    progressText: job.progressText,
    error: job.error,
    outputPath: job.outputPath,
    title: job.title,
    format: job.format,
    quality: job.quality,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  });
});

app.get("/api/info", async (req, res) => {
  try {
    const { url } = req.query;
    if (!url || !isValidYouTubeUrl(url)) {
      return res.status(400).json({ error: "Invalid YouTube URL" });
    }

    const details = await getInfoViaYtDlp(url);

    return res.json({
      title: details.title,
      author: details.uploader,
      thumbnail: details.thumbnail,
      lengthSeconds: String(details.duration || 0),
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch video info" });
  }
});

app.post("/api/download", async (req, res) => {
  try {
    const { url, format, quality } = req.body;

    if (!url || !isValidYouTubeUrl(url)) {
      return res.status(400).json({ error: "Invalid YouTube URL" });
    }

    if (!["mp4", "mp3"].includes(format)) {
      return res.status(400).json({ error: "Format must be mp4 or mp3" });
    }

    const info = await getInfoViaYtDlp(url);
    const title = safeTitle(info.title);
    const outputBase = `${title}_${Date.now()}`;

    if (!fs.existsSync(downloadDirectory)) {
      fs.mkdirSync(downloadDirectory, { recursive: true });
    }

    const outputTemplate = path.join(downloadDirectory, `${outputBase}.%(ext)s`);
    const outputPath = path.join(downloadDirectory, `${outputBase}.${format}`);
    const job = createJob({
      title,
      format,
      quality,
      outputPath,
    });

    res.json({ success: true, jobId: job.id, message: "Download started" });

    startDownloadJob({
      url,
      format,
      quality,
      outputTemplate,
      outputPath,
      job,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Download failed. Try a different video/quality." });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

async function startServer() {
  try {
    loadPersistedSettings();
    await ensureYtDlpBinary();
    ytDlpWrap = new YTDlpWrap(ytDlpBinaryPath);

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log(`Downloaded files will be saved in: ${downloadDirectory}`);
    });
  } catch (error) {
    console.error("Failed to initialize yt-dlp backend:", error);
    process.exit(1);
  }
}

startServer();
