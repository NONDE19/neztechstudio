# ReelForge

ReelForge is a React/Vite studio served by an Express API. It supports product-ad storyboards, quick provider-generated clips, and longer multi-scene videos.

## Requirements

- Node.js 22.13 or later (the server uses Node's built-in SQLite module)
- npm
- FFmpeg and FFprobe on `PATH` for final video assembly; configure `FFMPEG_PATH` and `FFPROBE_PATH` if needed
- Gemini and Agnes API keys for their respective generation features

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `AUTH_PASSWORD` to a password of at least 11 characters. For internet-facing deployments, use a unique random password of 16 or more characters. Generate one with:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"
   ```

3. Set `GEMINI_API_KEY` and `AGNES_API_KEY` for the features you intend to use.
4. Install dependencies and start the application:

   ```powershell
   npm ci
   npm run dev
   ```

5. Open `http://localhost:3000` and sign in with `AUTH_PASSWORD`.

The password is never sent as a URL parameter or stored in browser storage. Successful sign-in creates a 12-hour, HttpOnly, SameSite=Strict cookie. Changing `AUTH_PASSWORD` and restarting the server invalidates active sessions.

Login attempts are limited to 10 per IP per 15 minutes; generation endpoints are limited to 20 per IP per 15 minutes. General authenticated API traffic is limited to 2,000 requests per IP per 15 minutes to accommodate job-status polling.

## Video durations and assembly

- **Quick clip** submits one provider request and remains limited to 4-12 seconds.
- **Storyboard video** supports 180-300 seconds (3-5 minutes). The server creates at least 15 individual clips, serially generates them, downloads each, then uses FFmpeg to stitch and validate a final MP4 before enabling download.
- Upload an optional person reference image (JPEG, PNG, or WebP, up to 4 MB) to guide quick clips and each storyboard scene. Agnes fetches a temporary, unguessable image URL from `APP_URL`; it expires after 7 days. Use a publicly reachable HTTPS `APP_URL` because Agnes cannot fetch images from localhost.
- Each clip is separately billed and subject to provider availability. A failure pauses the job; resume continues from stored provider IDs and completed clips.
- Long-video creation requires FFmpeg/FFprobe with H.264 and AAC support. Assembly occurs on the server and needs temporary disk space for all clips and the final encode.

## Persistence and deployment

By default, render job records are stored in `data/reelforge.sqlite` and creative job files/videos in `data/creative-jobs`. Override these with `DATABASE_PATH` and `CREATIVE_JOBS_DIR`. Existing installations can point `CREATIVE_JOBS_DIR` at their previous job folder to keep using its saved files. Keep the data directory on durable storage and back it up.

The SQLite database, sessions, and rate limits are designed for a **single server process on one host**. Do not run multiple replicas against the same SQLite file. Sessions and rate-limit counters reset when the process restarts.

### Free Render deployment

The root `render.yaml` defines a free Docker web service using this repository's Dockerfile, including FFmpeg/FFprobe. In Render, create a Blueprint from this repository's `main` branch and enter `AUTH_PASSWORD` and the API keys in the dashboard when prompted. Set a unique `AUTH_PASSWORD` of at least 16 characters. Gemini powers the Product Studio's AI features; Agnes is needed for provider-generated video features.

Render's free web services sleep after 15 minutes without traffic and have ephemeral storage. SQLite data, uploaded references, and generated jobs/files can be lost when the service sleeps, restarts, or redeploys. This free deployment is suitable for trying the app, not durable production use. Render supplies `RENDER_EXTERNAL_URL`, which the app uses for public image-reference URLs when `APP_URL` is unset.

Build and run with Docker:

```powershell
docker build -t reelforge .
docker volume create reelforge-data
docker run --rm -p 3000:3000 `
  --env AUTH_PASSWORD `
  --env GEMINI_API_KEY `
  --env AGNES_API_KEY `
  -v reelforge-data:/app/data `
  reelforge
```

The image installs FFmpeg/FFprobe and exposes `/api/health` for health checks. For internet-facing use, terminate TLS at a trusted reverse proxy and do not expose the app directly over plain HTTP. Keep API keys and `AUTH_PASSWORD` in the deployment platform's secret manager, not in the image.

## Validation

```powershell
npm run lint
npm test
npm run build
```
