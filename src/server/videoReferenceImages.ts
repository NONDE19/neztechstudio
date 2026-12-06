import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

const REFERENCE_IMAGE_DIR = path.join(
  process.env.CREATIVE_JOBS_DIR?.trim() ||
    path.join(process.cwd(), "data", "creative-jobs"),
  "reference-images"
);
const MAX_REFERENCE_IMAGE_BYTES = 5 * 1024 * 1024;
const REFERENCE_IMAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const IMAGE_TYPES = {
  jpeg: { mimeType: "image/jpeg", extension: "jpg" },
  png: { mimeType: "image/png", extension: "png" },
  webp: { mimeType: "image/webp", extension: "webp" },
} as const;

function matchesImageSignature(
  bytes: Buffer,
  format: keyof typeof IMAGE_TYPES
): boolean {
  if (format === "jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (format === "png") {
    return bytes.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
  }
  return (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  );
}

function badRequest(message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function publicAppOrigin(): string {
  const configuredUrl =
    process.env.APP_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim();
  if (!configuredUrl) {
    throw badRequest(
      "Set APP_URL to your public HTTPS app URL before using image references."
    );
  }

  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw badRequest("APP_URL must be a valid public HTTPS URL.");
  }

  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    url.username ||
    url.password
  ) {
    throw badRequest(
      "Set APP_URL to your public HTTPS app URL; Agnes cannot access localhost."
    );
  }

  return url.origin;
}

export async function createVideoReferenceImageUrl(
  dataUrl: string
): Promise<string> {
  const origin = publicAppOrigin();
  const match =
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);

  if (!match) {
    throw badRequest("Upload a JPEG, PNG, or WebP reference image.");
  }

  const imageFormat = match[1] as keyof typeof IMAGE_TYPES;
  const imageType = IMAGE_TYPES[imageFormat];
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > MAX_REFERENCE_IMAGE_BYTES) {
    throw badRequest("Reference images must be smaller than 5 MB.");
  }
  if (!matchesImageSignature(bytes, imageFormat)) {
    throw badRequest("The uploaded file does not match its image format.");
  }

  await cleanupExpiredVideoReferenceImages();
  await fs.mkdir(REFERENCE_IMAGE_DIR, { recursive: true });

  const token = randomBytes(32).toString("hex");
  const filePath = path.join(
    REFERENCE_IMAGE_DIR,
    `${token}.${imageType.extension}`
  );
  await fs.writeFile(filePath, bytes, { flag: "wx", mode: 0o600 });

  return new URL(`/media/video-reference/${token}`, origin).toString();
}

export async function getVideoReferenceImage(
  token: string
): Promise<{ bytes: Buffer; mimeType: string } | null> {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return null;
  }

  for (const imageType of Object.values(IMAGE_TYPES)) {
    const filePath = path.join(
      REFERENCE_IMAGE_DIR,
      `${token}.${imageType.extension}`
    );

    try {
      const file = await fs.stat(filePath);
      if (Date.now() - file.mtimeMs > REFERENCE_IMAGE_TTL_MS) {
        await fs.unlink(filePath);
        return null;
      }

      return {
        bytes: await fs.readFile(filePath),
        mimeType: imageType.mimeType,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }

  return null;
}

export async function cleanupExpiredVideoReferenceImages(): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(REFERENCE_IMAGE_DIR, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }
    throw error;
  }

  const expirationTime = Date.now() - REFERENCE_IMAGE_TTL_MS;
  for (const entry of entries) {
    if (
      !entry.isFile() ||
      !/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(entry.name)
    ) {
      continue;
    }

    const filePath = path.join(REFERENCE_IMAGE_DIR, entry.name);
    try {
      const file = await fs.stat(filePath);
      if (file.mtimeMs <= expirationTime) {
        await fs.unlink(filePath);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }
}
