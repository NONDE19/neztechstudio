import type {
  AspectRatio,
  BackdropStyle,
  BrandKit,
  StoryboardPlan,
  StoryboardScene,
} from "../types.ts";

export interface CompositorAssets {
  productSource: HTMLImageElement | HTMLCanvasElement | null;
  backdropImage: HTMLImageElement | null;
  logoImage: HTMLImageElement | null;
  isCutout: boolean;
}

export interface RenderFrameOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeSec: number;
  storyboard: StoryboardPlan;
  brandKit: BrandKit;
  aspectRatio: AspectRatio;
  assets: CompositorAssets;
  showSafeZones?: boolean;
}

export function getCanvasDimensions(
  aspectRatio: AspectRatio,
  mode: "preview" | "export"
): { width: number; height: number } {
  if (aspectRatio === "1:1") {
    return mode === "export"
      ? { width: 1080, height: 1080 }
      : { width: 540, height: 540 };
  }
  if (aspectRatio === "16:9") {
    return mode === "export"
      ? { width: 1280, height: 720 }
      : { width: 640, height: 360 };
  }
  return mode === "export"
    ? { width: 720, height: 1280 }
    : { width: 450, height: 800 };
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  if (!words.length || !words[0]) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export function resolveActiveScene(
  storyboard: StoryboardPlan,
  timeSec: number
): {
  scene: StoryboardScene;
  sceneIndex: number;
  sceneElapsed: number;
  sceneProgress: number;
} {
  let cursor = 0;
  for (let i = 0; i < storyboard.scenes.length; i++) {
    const s = storyboard.scenes[i];
    if (timeSec < cursor + s.durationSec || i === storyboard.scenes.length - 1) {
      const elapsed = Math.max(0, timeSec - cursor);
      const progress = Math.min(1, elapsed / Math.max(0.1, s.durationSec));
      return {
        scene: s,
        sceneIndex: i,
        sceneElapsed: elapsed,
        sceneProgress: progress,
      };
    }
    cursor += s.durationSec;
  }
  const fallback = storyboard.scenes[0];
  return {
    scene: fallback,
    sceneIndex: 0,
    sceneElapsed: 0,
    sceneProgress: 0,
  };
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  style: BackdropStyle,
  progress: number,
  globalTime: number,
  backdropImg: HTMLImageElement | null
): void {
  if (style === "sunlit_travertine" && backdropImg && backdropImg.complete) {
    // Cover-crop with gentle Ken Burns drift
    const scale = 1.04 + progress * 0.06;
    const imgRatio = backdropImg.width / Math.max(1, backdropImg.height);
    const canvasRatio = w / h;
    let drawW = w * scale;
    let drawH = h * scale;
    if (imgRatio > canvasRatio) {
      drawW = drawH * imgRatio;
    } else {
      drawH = drawW / imgRatio;
    }
    const dx = (w - drawW) / 2 + Math.sin(globalTime * 0.4) * (w * 0.015);
    const dy = (h - drawH) / 2;
    ctx.drawImage(backdropImg, dx, dy, drawW, drawH);

    // Subtle warm scrim for consistent text legibility
    const scrim = ctx.createLinearGradient(0, 0, 0, h);
    scrim.addColorStop(0, "rgba(15, 23, 42, 0.36)");
    scrim.addColorStop(0.45, "rgba(15, 23, 42, 0.08)");
    scrim.addColorStop(1, "rgba(15, 23, 42, 0.58)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  const palettes: Record<
    BackdropStyle,
    { top: string; mid: string; bottom: string; glow: string }
  > = {
    sunlit_travertine: {
      top: "#D6CEC2",
      mid: "#EAE4DA",
      bottom: "#B8AEA0",
      glow: "rgba(255, 248, 235, 0.55)",
    },
    studio_light: {
      top: "#E2E8F0",
      mid: "#F8FAFC",
      bottom: "#CBD5E1",
      glow: "rgba(255, 255, 255, 0.8)",
    },
    moody_slate: {
      top: "#090D16",
      mid: "#141D2E",
      bottom: "#070A12",
      glow: "rgba(59, 130, 246, 0.24)",
    },
    sage_mist: {
      top: "#23352C",
      mid: "#364F42",
      bottom: "#19261F",
      glow: "rgba(167, 243, 208, 0.20)",
    },
  };

  const p = palettes[style] ?? palettes.studio_light;
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, p.top);
  bgGrad.addColorStop(0.55, p.mid);
  bgGrad.addColorStop(1, p.bottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Sweeping studio spotlight
  const spotX = w * (0.38 + Math.sin(globalTime * 0.55) * 0.14);
  const spotY = h * 0.44;
  const rad = Math.max(w, h) * 0.55;
  const radial = ctx.createRadialGradient(spotX, spotY, 10, spotX, spotY, rad);
  radial.addColorStop(0, p.glow);
  radial.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural podium horizon line
  const horizonY = h * 0.72;
  ctx.fillStyle =
    style === "studio_light" ? "rgba(15, 23, 42, 0.05)" : "rgba(0, 0, 0, 0.22)";
  ctx.fillRect(0, horizonY, w, h - horizonY);
  ctx.strokeStyle =
    style === "studio_light"
      ? "rgba(15, 23, 42, 0.08)"
      : "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(w, horizonY);
  ctx.stroke();
}

export function renderCompositorFrame(opts: RenderFrameOptions): void {
  const {
    ctx,
    width: w,
    height: h,
    timeSec,
    storyboard,
    brandKit,
    aspectRatio,
    assets,
    showSafeZones,
  } = opts;

  const { scene, sceneElapsed, sceneProgress } = resolveActiveScene(
    storyboard,
    timeSec
  );

  // 1. Backdrop
  drawBackdrop(
    ctx,
    w,
    h,
    scene.backdropStyle,
    sceneProgress,
    timeSec,
    assets.backdropImage
  );

  const isLightBackdrop = scene.backdropStyle === "studio_light";
  const isVertical = aspectRatio === "9:16";
  const isSquare = aspectRatio === "1:1";

  // 2. Product Showcase (0% label distortion — crisp original pixels + 2.5D motion)
  if (assets.productSource) {
    const srcW = Number(assets.productSource.width) || 600;
    const srcH = Number(assets.productSource.height) || 600;

    const baseBox = isVertical ? w * 0.58 : isSquare ? w * 0.44 : h * 0.56;
    const imgAspect = srcW / Math.max(1, srcH);
    const drawBaseW = imgAspect >= 1 ? baseBox : baseBox * imgAspect;
    const drawBaseH = imgAspect >= 1 ? baseBox / imgAspect : baseBox;

    let scale = 1;
    let offsetX = 0;
    let offsetY = 0;
    let rotRad = 0;

    if (scene.cameraPreset === "push_in") {
      scale = 0.94 + easeOutCubic(sceneProgress) * 0.14;
      offsetY = Math.sin(timeSec * 1.4) * (h * 0.004);
    } else if (scene.cameraPreset === "orbit_float") {
      scale = 1.02 + Math.sin(sceneProgress * Math.PI) * 0.05;
      offsetY = Math.sin(timeSec * 2.1) * (h * 0.015);
      offsetX = Math.cos(timeSec * 1.1) * (w * 0.015);
      rotRad = Math.sin(timeSec * 1.3) * 0.025;
    } else if (scene.cameraPreset === "pan_left") {
      scale = 1.05;
      offsetX = (0.5 - sceneProgress) * (w * 0.1);
    } else if (scene.cameraPreset === "cta_reveal") {
      scale = 0.84;
      offsetY = -h * 0.05;
    }

    const centerX = (aspectRatio === "16:9" ? w * 0.68 : w * 0.5) + offsetX;
    const centerY = (isVertical ? h * 0.51 : h * 0.5) + offsetY;
    const finalW = drawBaseW * scale;
    const finalH = drawBaseH * scale;

    // Contact shadow below product
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.filter = `blur(${Math.round(w * 0.022)}px)`;
    ctx.beginPath();
    ctx.ellipse(
      centerX,
      centerY + finalH * 0.49,
      finalW * 0.34,
      finalH * 0.045,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    // Draw product
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(rotRad);
    if (!assets.isCutout) {
      drawRoundedRectPath(
        ctx,
        -finalW / 2,
        -finalH / 2,
        finalW,
        finalH,
        Math.round(w * 0.032)
      );
      ctx.clip();
    } else {
      ctx.shadowColor = "rgba(0, 0, 0, 0.24)";
      ctx.shadowBlur = Math.round(w * 0.04);
      ctx.shadowOffsetY = Math.round(h * 0.015);
    }
    ctx.drawImage(
      assets.productSource,
      -finalW / 2,
      -finalH / 2,
      finalW,
      finalH
    );
    ctx.restore();
  }

  // 3. Top Brand Header + Offer Badge (Safe-Zone Aware)
  const padX = Math.round(w * 0.07);
  const topY = isVertical ? Math.round(h * 0.085) : Math.round(h * 0.07);

  ctx.save();
  // Brand Logo or Wordmark
  if (assets.logoImage && assets.logoImage.complete) {
    const logoH = Math.round(h * 0.042);
    const logoW =
      logoH * (assets.logoImage.width / Math.max(1, assets.logoImage.height));
    ctx.drawImage(assets.logoImage, padX, topY, logoW, logoH);
  } else {
    ctx.font = `700 ${Math.round(w * 0.036)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = isLightBackdrop ? "#0F172A" : "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.fillText(brandKit.name, padX, topY + Math.round(h * 0.018));
  }

  // Offer pill on top-right
  if (storyboard.offerBadge) {
    const badgeFontSize = Math.round(w * 0.025);
    ctx.font = `600 ${badgeFontSize}px "JetBrains Mono", monospace`;
    const badgeText = storyboard.offerBadge.toUpperCase();
    const tw = ctx.measureText(badgeText).width;
    const bx = w - padX - tw - Math.round(w * 0.045);
    const by = topY;
    const bw = tw + Math.round(w * 0.045);
    const bh = Math.round(badgeFontSize * 1.9);

    ctx.fillStyle = brandKit.primaryColor;
    drawRoundedRectPath(ctx, bx, by, bw, bh, bh / 2);
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, bx + Math.round(w * 0.0225), by + bh / 2 + 1);
  }
  ctx.restore();

  // 4. Headline & Subtext
  const enterAlpha = easeOutCubic(Math.min(1, sceneElapsed / 0.4));
  const enterShift = (1 - enterAlpha) * (h * 0.02);

  ctx.save();
  ctx.globalAlpha = enterAlpha;
  const textAreaW = aspectRatio === "16:9" ? w * 0.44 : w - padX * 2;
  const headlineX = aspectRatio === "16:9" ? padX : w / 2;
  const headlineY =
    aspectRatio === "16:9"
      ? h * 0.34 + enterShift
      : isVertical
        ? h * 0.19 + enterShift
        : h * 0.16 + enterShift;

  const headSize = Math.round(w * (aspectRatio === "16:9" ? 0.044 : 0.068));
  ctx.font = `700 ${headSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = aspectRatio === "16:9" ? "left" : "center";
  ctx.textBaseline = "top";

  const headLines = wrapTextLines(ctx, scene.headline, textAreaW);
  const lineH = headSize * 1.12;

  // Soft legibility shadow behind text
  ctx.fillStyle = isLightBackdrop ? "#0F172A" : "#FFFFFF";
  if (!isLightBackdrop) {
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 12;
  }
  headLines.forEach((line, idx) => {
    ctx.fillText(line, headlineX, headlineY + idx * lineH);
  });

  // Subtext
  const subSize = Math.round(w * (aspectRatio === "16:9" ? 0.022 : 0.034));
  ctx.font = `500 ${subSize}px "DM Sans", sans-serif`;
  ctx.fillStyle = isLightBackdrop
    ? "rgba(15, 23, 42, 0.78)"
    : "rgba(248, 250, 252, 0.88)";
  const subLines = wrapTextLines(ctx, scene.subtext, textAreaW * 0.92);
  const subStartY = headlineY + headLines.length * lineH + Math.round(h * 0.012);
  subLines.forEach((line, idx) => {
    ctx.fillText(line, headlineX, subStartY + idx * (subSize * 1.3));
  });
  ctx.restore();

  // 5. Word-by-Word Synchronized Captions (inside bottom safe zone)
  const words = scene.voiceover.trim().split(/\s+/).filter(Boolean);
  if (words.length > 0 && scene.role !== "cta") {
    const chunkSize = 3;
    const totalChunks = Math.ceil(words.length / chunkSize);
    const activeChunkIdx = Math.min(
      totalChunks - 1,
      Math.floor(sceneProgress * totalChunks)
    );
    const chunkWords = words.slice(
      activeChunkIdx * chunkSize,
      activeChunkIdx * chunkSize + chunkSize
    );
    const captionLine = chunkWords.join(" ");

    ctx.save();
    const capSize = Math.round(w * (aspectRatio === "16:9" ? 0.024 : 0.042));
    ctx.font = `700 ${capSize}px "Plus Jakarta Sans", sans-serif`;
    const capW = ctx.measureText(captionLine).width + Math.round(w * 0.07);
    const capH = Math.round(capSize * 1.75);
    const capX =
      aspectRatio === "16:9" ? padX : Math.round((w - capW) / 2);
    const capY = isVertical
      ? Math.round(h * 0.76)
      : Math.round(h * 0.8);

    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    drawRoundedRectPath(ctx, capX, capY, capW, capH, Math.round(capH * 0.28));
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(captionLine, capX + capW / 2, capY + capH / 2 + 1);
    ctx.restore();
  }

  // 6. CTA Button Card on Final Scene
  if (scene.role === "cta") {
    ctx.save();
    const ctaAlpha = easeOutCubic(Math.min(1, sceneElapsed / 0.45));
    ctx.globalAlpha = ctaAlpha;
    const ctaText = storyboard.ctaLabel || brandKit.defaultCta || "Shop Now";
    const ctaFontSize = Math.round(w * (aspectRatio === "16:9" ? 0.025 : 0.04));
    ctx.font = `700 ${ctaFontSize}px "Plus Jakarta Sans", sans-serif`;
    const btnW = Math.max(
      w * 0.44,
      ctx.measureText(ctaText).width + Math.round(w * 0.14)
    );
    const btnH = Math.round(ctaFontSize * 2.35);
    const btnX = aspectRatio === "16:9" ? padX : Math.round((w - btnW) / 2);
    const btnY = isVertical ? Math.round(h * 0.75) : Math.round(h * 0.76);

    ctx.fillStyle = brandKit.primaryColor;
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    drawRoundedRectPath(ctx, btnX, btnY, btnW, btnH, Math.round(btnH / 2));
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ctaText, btnX + btnW / 2, btnY + btnH / 2 + 1);
    ctx.restore();
  }

  // 7. Optional TikTok / Reels Safe-Zone Overlay Guide (preview only)
  if (showSafeZones && isVertical) {
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.75)";
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    // Top UI deadzone (~14% top) & Bottom caption/description deadzone (~22% bottom) & Right icons (~15%)
    const safeTop = Math.round(h * 0.075);
    const safeBottom = Math.round(h * 0.83);
    const safeRight = Math.round(w * 0.86);
    ctx.strokeRect(12, safeTop, safeRight - 12, safeBottom - safeTop);

    ctx.fillStyle = "rgba(56, 189, 248, 0.9)";
    ctx.font = `600 ${Math.round(w * 0.024)}px "JetBrains Mono", monospace`;
    ctx.fillText("9:16 SAFE ZONE", 18, safeTop + 18);
    ctx.restore();
  }
}

export interface ExportProgressInfo {
  percent: number;
  phase: "preparing_audio" | "encoding_frames" | "finalizing";
  elapsedSec: number;
  totalSec: number;
  sceneLabel: string;
}

export async function exportReelToWebM(params: {
  storyboard: StoryboardPlan;
  brandKit: BrandKit;
  aspectRatio: AspectRatio;
  assets: CompositorAssets;
  audioBase64: string | null;
  onProgress: (info: ExportProgressInfo) => void;
}): Promise<Blob> {
  const { width, height } = getCanvasDimensions(params.aspectRatio, "export");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable for export.");
  }

  const totalSec = Math.max(
    1,
    params.storyboard.scenes.reduce((acc, s) => acc + s.durationSec, 0)
  );
  const firstSceneLabel = params.storyboard.scenes[0]?.title || "Scene 1";

  const fps = 30;
  const videoStream = canvas.captureStream(fps);
  const combinedStream = new MediaStream();
  videoStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));

  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  if (params.audioBase64) {
    params.onProgress({
      percent: 0,
      phase: "preparing_audio",
      elapsedSec: 0,
      totalSec,
      sceneLabel: firstSceneLabel,
    });
    try {
      const binary = atob(params.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      audioCtx = new AudioContext();
      const decoded = await audioCtx.decodeAudioData(bytes.buffer.slice(0));
      const dest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = decoded;
      audioSource.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
    } catch (error) {
      if (audioCtx) await audioCtx.close();
      audioCtx = null;
      videoStream.getTracks().forEach((track) => track.stop());
      throw new Error(
        "Could not decode the audio track for export. Try a WAV, MP3, or AAC file.",
        { cause: error }
      );
    }
  }

  const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
    ? "video/webm;codecs=vp9,opus"
    : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
      ? "video/webm;codecs=vp8"
      : "video/webm";

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 4_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  return new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => {
      if (audioCtx) void audioCtx.close();
      reject(new Error("MediaRecorder failed while exporting video."));
    };

    recorder.onstop = () => {
      if (audioCtx) void audioCtx.close();
      resolve(new Blob(chunks, { type: "video/webm" }));
    };

    recorder.start(250);
    if (audioSource) audioSource.start(0);

    const startTime = performance.now();
    const tick = () => {
      const elapsedSec = (performance.now() - startTime) / 1000;
      if (elapsedSec >= totalSec) {
        renderCompositorFrame({
          ctx,
          width,
          height,
          timeSec: totalSec - 0.01,
          storyboard: params.storyboard,
          brandKit: params.brandKit,
          aspectRatio: params.aspectRatio,
          assets: params.assets,
          showSafeZones: false,
        });
        params.onProgress({
          percent: 100,
          phase: "finalizing",
          elapsedSec: totalSec,
          totalSec,
          sceneLabel:
            params.storyboard.scenes[params.storyboard.scenes.length - 1]
              ?.title || "Final Scene",
        });
        if (audioSource) {
          try {
            audioSource.stop();
          } catch {
            // ignore
          }
        }
        recorder.stop();
        return;
      }

      const active = resolveActiveScene(params.storyboard, elapsedSec);

      renderCompositorFrame({
        ctx,
        width,
        height,
        timeSec: elapsedSec,
        storyboard: params.storyboard,
        brandKit: params.brandKit,
        aspectRatio: params.aspectRatio,
        assets: params.assets,
        showSafeZones: false,
      });

      params.onProgress({
        percent: Math.min(99, Math.round((elapsedSec / totalSec) * 100)),
        phase: "encoding_frames",
        elapsedSec,
        totalSec,
        sceneLabel: `Scene ${active.sceneIndex + 1}/${params.storyboard.scenes.length} · ${active.scene.title}`,
      });
      requestAnimationFrame(tick);
    };

    requestAnimationFrame(tick);
  });
}
