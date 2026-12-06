import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("stores an unguessable image URL for Agnes and serves the uploaded bytes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "reelforge-reference-"));
  const originalDirectory = process.env.CREATIVE_JOBS_DIR;
  const originalAppUrl = process.env.APP_URL;
  const originalRenderExternalUrl = process.env.RENDER_EXTERNAL_URL;

  try {
    process.env.CREATIVE_JOBS_DIR = directory;
    delete process.env.APP_URL;
    process.env.RENDER_EXTERNAL_URL = "https://studio.example.com";
    const {
      createVideoReferenceImageUrl,
      getVideoReferenceImage,
    } = await import("./videoReferenceImages.ts");
    const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const url = await createVideoReferenceImageUrl(dataUrl);

    assert.match(url, /^https:\/\/studio\.example\.com\/media\/video-reference\/[a-f0-9]{64}$/);

    const token = new URL(url).pathname.split("/").at(-1) || "";
    const image = await getVideoReferenceImage(token);
    assert.equal(image?.mimeType, "image/png");
    assert.deepEqual(image?.bytes, Buffer.from("iVBORw0KGgo=", "base64"));
    assert.equal(await getVideoReferenceImage("invalid"), null);
  } finally {
    if (originalDirectory === undefined) delete process.env.CREATIVE_JOBS_DIR;
    else process.env.CREATIVE_JOBS_DIR = originalDirectory;
    if (originalAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = originalAppUrl;
    if (originalRenderExternalUrl === undefined) {
      delete process.env.RENDER_EXTERNAL_URL;
    } else {
      process.env.RENDER_EXTERNAL_URL = originalRenderExternalUrl;
    }
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects localhost URLs and malformed image input", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "reelforge-reference-"));
  const originalDirectory = process.env.CREATIVE_JOBS_DIR;
  const originalAppUrl = process.env.APP_URL;

  try {
    process.env.CREATIVE_JOBS_DIR = directory;
    process.env.APP_URL = "http://localhost:3000";
    const { createVideoReferenceImageUrl } = await import(
      "./videoReferenceImages.ts"
    );

    await assert.rejects(
      createVideoReferenceImageUrl("data:image/png;base64,iVBORw0KGgo="),
      /public HTTPS app URL/
    );

    process.env.APP_URL = "https://studio.example.com";
    await assert.rejects(
      createVideoReferenceImageUrl("data:text/plain;base64,SGVsbG8="),
      /JPEG, PNG, or WebP/
    );
  } finally {
    if (originalDirectory === undefined) delete process.env.CREATIVE_JOBS_DIR;
    else process.env.CREATIVE_JOBS_DIR = originalDirectory;
    if (originalAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = originalAppUrl;
    await rm(directory, { recursive: true, force: true });
  }
});
