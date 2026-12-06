export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to read file as data URL."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read selected file."));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

export async function imageUrlToCompactDataUrl(
  src: string,
  maxDim = 768
): Promise<string | null> {
  try {
    const img = await loadImageElement(src);
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}

/**
 * Deterministic client-side studio background isolation.
 * Samples border pixels to estimate backdrop color, then smoothly feathers alpha
 * for pixels close to that studio background while preserving interior highlights.
 */
export function isolateSubjectCutout(
  img: HTMLImageElement,
  tolerance = 36
): HTMLCanvasElement {
  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Sample 12 perimeter points (top/sides) to find dominant background color
  const sampleCoords: Array<[number, number]> = [
    [2, 2],
    [w - 3, 2],
    [Math.floor(w * 0.25), 2],
    [Math.floor(w * 0.75), 2],
    [2, Math.floor(h * 0.25)],
    [w - 3, Math.floor(h * 0.25)],
    [2, Math.floor(h * 0.5)],
    [w - 3, Math.floor(h * 0.5)],
  ];

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  for (const [sx, sy] of sampleCoords) {
    const idx = (sy * w + sx) * 4;
    if (data[idx + 3] < 20) {
      // Already transparent PNG
      return canvas;
    }
    rSum += data[idx];
    gSum += data[idx + 1];
    bSum += data[idx + 2];
    count += 1;
  }

  const bgR = rSum / count;
  const bgG = gSum / count;
  const bgB = bSum / count;

  // Flood-fill from edges so interior white labels on bottles are NEVER erased!
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const isBgLike = (pIdx: number): number => {
    const i = pIdx * 4;
    const dr = data[i] - bgR;
    const dg = data[i + 1] - bgG;
    const db = data[i + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  // Seed perimeter pixels
  for (let x = 0; x < w; x++) {
    const top = x;
    const bottom = (h - 1) * w + x;
    if (isBgLike(top) < tolerance * 1.35) {
      visited[top] = 1;
      queue[tail++] = top;
    }
    if (isBgLike(bottom) < tolerance * 1.45) {
      visited[bottom] = 1;
      queue[tail++] = bottom;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    const left = y * w;
    const right = y * w + (w - 1);
    if (!visited[left] && isBgLike(left) < tolerance * 1.35) {
      visited[left] = 1;
      queue[tail++] = left;
    }
    if (!visited[right] && isBgLike(right) < tolerance * 1.35) {
      visited[right] = 1;
      queue[tail++] = right;
    }
  }

  const hardCutoff = tolerance;
  const softCutoff = tolerance * 1.65;

  while (head < tail) {
    const curr = queue[head++];
    const dist = isBgLike(curr);
    const px = curr % w;
    const py = (curr - px) / w;

    if (dist <= hardCutoff) {
      data[curr * 4 + 3] = 0;
    } else if (dist <= softCutoff) {
      const alphaFactor = (dist - hardCutoff) / (softCutoff - hardCutoff);
      data[curr * 4 + 3] = Math.round(data[curr * 4 + 3] * alphaFactor);
    }

    const neighbors = [
      px > 0 ? curr - 1 : -1,
      px < w - 1 ? curr + 1 : -1,
      py > 0 ? curr - w : -1,
      py < h - 1 ? curr + w : -1,
    ];
    for (const next of neighbors) {
      if (next >= 0 && !visited[next] && isBgLike(next) <= softCutoff) {
        visited[next] = 1;
        queue[tail++] = next;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}
