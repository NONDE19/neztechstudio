import assert from "node:assert/strict";
import test from "node:test";
import { createAgnesVideo } from "./agnesVideo.ts";

test("submits uploaded images as Agnes reference media", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.AGNES_API_KEY;
  const originalBaseUrl = process.env.AGNES_API_BASE;
  let submittedBody: Record<string, unknown> | undefined;

  try {
    process.env.AGNES_API_KEY = "test-api-key";
    process.env.AGNES_API_BASE = "https://agnes.example.com";
    globalThis.fetch = async (_input, init) => {
      submittedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ video_id: "video-123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const result = await createAgnesVideo({
      prompt: "Use <Picture 1> as the character reference.",
      seconds: 5,
      aspectRatio: "16:9",
      referenceImageUrl: "https://studio.example.com/media/video-reference/token",
    });

    assert.equal(result.videoId, "video-123");
    assert.equal(submittedBody?.mode, "reference");
    assert.deepEqual(submittedBody?.images, [
      "https://studio.example.com/media/video-reference/token",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.AGNES_API_KEY;
    else process.env.AGNES_API_KEY = originalApiKey;
    if (originalBaseUrl === undefined) delete process.env.AGNES_API_BASE;
    else process.env.AGNES_API_BASE = originalBaseUrl;
  }
});
