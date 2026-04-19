# YouTube Downloader Pro

Modern full-stack YouTube downloader web app.

You can:
- Paste a YouTube URL
- Analyze video details (title, channel, duration, thumbnail)
- Download as MP4 with quality selection
- Download as MP3 with bitrate selection
- Track live progress
- View download history
- Set and save custom download folder path

## 1. Requirements

- Node.js 18 or newer
- Internet connection

Note:
- On first run, the app downloads a `yt-dlp` binary automatically into the local `bin/` folder.

## 2. Packages Used

Installed from `package.json`:
- `express` - backend server and API routes
- `cors` - cross-origin support
- `yt-dlp-wrap` - YouTube download engine wrapper
- `ffmpeg-static` - bundled ffmpeg path for media processing
- `sanitize-filename` - safe output filenames

## 3. Install Steps

From project folder:

```bash
npm install
```

This installs all dependencies listed above.

## 4. Run the App

```bash
npm start
```

Open in browser:

```text
http://localhost:3000
```

## 5. How to Use (User Steps)

1. Open the app in your browser.
2. Paste YouTube link in the URL field.
3. Click **Analyze Video**.
4. (Optional) Change save folder path and click **Save Folder**.
5. Choose one format:
	 - **MP4**: choose quality (`highest`, `720p`, `480p`, `360p`)
	 - **MP3**: choose bitrate (`320`, `192`, `128` kbps)
6. Click **Download MP4** or **Download MP3**.
7. Watch progress bar and status updates.
8. Check **Download History** for recent jobs.

## 6. Download Save Location

Default folder:

```text
C:\Users\<YourUser>\Downloads\YtDownloader
```

If you save a custom folder in the app UI, it is persisted in:

```text
data/settings.json
```

## 7. Useful Scripts

- `npm start` - start server
- `npm run dev` - same as start (current setup)

## 8. Troubleshooting

- **Port already in use (`EADDRINUSE`)**:
	stop the running Node process using port `3000`, then run `npm start` again.

- **First launch is slow**:
	app may be downloading `yt-dlp` binary to `bin/`.

- **Download failed for one video**:
	try another quality or format first, then retry.

## 9. Legal Note

Download only content you have permission to download and use.