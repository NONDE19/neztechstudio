const AGNES_MODEL = "agnes-video-2.5-flash";

function getConfig() {
  const apiKey = process.env.AGNES_API_KEY?.trim();

  if (!apiKey) {
    throw new Error("AGNES_API_KEY is not configured.");
  }

  const baseUrl = (
    process.env.AGNES_API_BASE || "https://apihub.agnes-ai.com"
  ).replace(/\/+$/, "");

  return { apiKey, baseUrl };
}

async function agnesRequest(url: string, options: RequestInit = {}) {
  const { apiKey } = getConfig();

  const response = await fetch(url, {
    ...options,
    signal: options.signal ?? AbortSignal.timeout(90_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.message ||
      `Agnes API returned HTTP ${response.status}`;

    throw new Error(message);
  }

  return data;
}

export async function createAgnesVideo(input: {
  prompt: string;
  seconds: number;
  aspectRatio: string;
  referenceImageUrl?: string | null;
}) {
  const { baseUrl } = getConfig();

  const seconds = Math.max(4, Math.min(12, Math.round(input.seconds)));
  const hasImageReference = Boolean(input.referenceImageUrl);

  const result = await agnesRequest(`${baseUrl}/v1/videos`, {
    method: "POST",
    body: JSON.stringify({
      model: AGNES_MODEL,
      prompt: input.prompt,
      mode: hasImageReference ? "reference" : "text",
      seconds: String(seconds),
      size: "720P",
      aspect_ratio: input.aspectRatio,
      n: 1,
      ...(hasImageReference
        ? { images: [input.referenceImageUrl] }
        : {}),
    }),
  });

  const videoId = result.video_id || result.id;

  if (!videoId) {
    throw new Error("Agnes did not return a video ID.");
  }

  return {
    videoId: String(videoId),
    status: result.status || "queued",
    progress: Number(result.progress || 0),
  };
}

export async function getAgnesVideo(videoId: string) {
  const { baseUrl } = getConfig();

  const url = new URL(`${baseUrl}/agnesapi`);
  url.searchParams.set("video_id", videoId);
  url.searchParams.set("model_name", AGNES_MODEL);

  const result = await agnesRequest(url.toString());

  return {
    videoId,
    status: String(result.status || "processing").toLowerCase(),
    progress: Math.min(100, Math.max(0, Number(result.progress || 0))),
    videoUrl: result.url || result.video_url || null,
    error: result.error || null,
  };
}
