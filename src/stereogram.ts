/**
 * Autostereogram generation (cross-eyed / SIRTS)
 *
 * Algorithm: Thimbleby, Inglis & Witten (1994) adapted for texture stereograms.
 * Cross-eyed viewing: nearer objects have LARGER separation (invert z before computing).
 */

export type DepthConvention = 'white-near' | 'white-far';

/** Convert jet colormap pixel [r,g,b] → depth value [0..1] (approx inverse of jet) */
function jetToDepth(r: number, g: number, b: number): number {
  // Jet goes: blue(0) → cyan → green → yellow → red(1)
  // Heuristic inversion via hue
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;

  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  if (max === min) return (rf + gf + bf) / 3;

  const d = max - min;
  let h = 0;
  if (max === rf) h = (gf - bf) / d + (gf < bf ? 6 : 0);
  else if (max === gf) h = (bf - rf) / d + 2;
  else h = (rf - gf) / d + 4;
  h /= 6;

  // Jet hue range is roughly 0.667 (blue) to 0.0 (red), mapped to 0..1 depth
  // blue (h≈0.667) = near=0, red (h≈0 or 1) = far=1
  // linear approximation: depth ≈ 1 - (h * 1.5) clamped, adjusted for the wrap
  let depth = 0;
  if (h >= 0.667) {
    depth = 0; // blue end = closest in jet
  } else {
    depth = 1 - h / 0.667;
  }
  return Math.max(0, Math.min(1, depth));
}

/** Detect whether an image looks like a jet colormap or grayscale, then extract depth [0..1] per pixel */
export function extractDepthMap(
  imageData: ImageData,
  convention: DepthConvention,
  isJet: boolean,
): Float32Array {
  const { width, height, data } = imageData;
  const depth = new Float32Array(width * height);

  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];

    let d: number;
    if (isJet) {
      d = jetToDepth(r, g, b);
    } else {
      // Grayscale (or treat as grayscale luminance)
      d = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    }

    // Apply convention
    if (convention === 'white-far') d = 1 - d;
    depth[i] = d;
  }
  return depth;
}

/** Heuristic: is this image likely a jet (colormap) image vs grayscale? */
export function detectIsJet(imageData: ImageData): boolean {
  const { data, width, height } = imageData;
  let coloredPixels = 0;
  const sample = Math.min(width * height, 5000);
  const step = Math.floor((width * height) / sample);

  for (let i = 0; i < width * height; i += step) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max - min > 30) coloredPixels++;
  }
  return coloredPixels / (sample) > 0.3;
}

function separation(z: number, eyeSep: number, mu: number): number {
  // Standard formula for wall-eyed; we negate z for cross-eyed
  // cross-eyed: near (high z) → larger separation
  const zc = 1 - z; // invert for cross-eyed
  return Math.round((eyeSep * (1 - mu * zc)) / (1 - mu * zc / 2));
}

export interface StereogramOptions {
  eyeSep?: number;      // eye separation in pixels (default: width/8)
  mu?: number;          // depth factor 0..1 (default: 0.3)
  showGuides?: boolean; // draw alignment squares at bottom (default: true)
  guideSize?: number;   // side length of alignment squares in pixels (default: 12)
  texScale?: number;    // texture zoom factor (default: 1.0)
  texOffsetX?: number;  // texture horizontal offset 0..1 (default: 0)
  texOffsetY?: number;  // texture vertical offset 0..1 (default: 0)
}

export function generateStereogram(
  depthMap: Float32Array,
  depthWidth: number,
  depthHeight: number,
  textureData: ImageData,
  opts: StereogramOptions = {},
): ImageData {
  const outWidth = depthWidth;
  const outHeight = depthHeight;
  const mu = opts.mu ?? 0.3;
  const eyeSep = opts.eyeSep ?? Math.round(outWidth / 8);
  const showGuides = opts.showGuides ?? true;
  const guideSize = opts.guideSize ?? 12;
  const texScale = opts.texScale ?? 1.0;
  const texOffsetX = opts.texOffsetX ?? 0;
  const texOffsetY = opts.texOffsetY ?? 0;

  const tw = textureData.width;
  const th = textureData.height;

  const out = new Uint8ClampedArray(outWidth * outHeight * 4);

  // Working buffers per row
  const same = new Int32Array(outWidth);
  const depthRow = new Float32Array(outWidth);

  for (let y = 0; y < outHeight; y++) {
    // Reset linkage array
    for (let x = 0; x < outWidth; x++) same[x] = x;

    // Sample depth row (scale from depth map dimensions)
    const dy = Math.floor((y / outHeight) * depthHeight);
    for (let x = 0; x < outWidth; x++) {
      const dx = Math.floor((x / outWidth) * depthWidth);
      depthRow[x] = depthMap[dy * depthWidth + dx];
    }

    // Build linkage constraints
    for (let x = 0; x < outWidth; x++) {
      const z = depthRow[x];
      const s = separation(z, eyeSep, mu);
      const left = x - Math.floor(s / 2);
      const right = left + s;

      if (left >= 0 && right < outWidth) {
        // Follow same[] chain for left
        let l = left;
        while (same[l] !== l) l = same[l];
        // Follow same[] chain for right
        let r = right;
        while (same[r] !== r) r = same[r];
        // Link if not already the same
        if (l !== r) {
          if (l < r) same[l] = r;
          else same[r] = l;
        }
      }
    }

    // Assign colors right-to-left
    for (let x = outWidth - 1; x >= 0; x--) {
      const base = (y * outWidth + x) * 4;
      if (same[x] === x) {
        // Free pixel — map full output → full texture, then apply scale and offset.
        // Scale > 1 zooms in (fewer tiles), scale < 1 zooms out (more tiles).
        const tx = (Math.floor((x / outWidth / texScale + texOffsetX) * tw) % tw + tw) % tw;
        const ty = (Math.floor((y / outHeight / texScale + texOffsetY) * th) % th + th) % th;
        const ti = (ty * tw + tx) * 4;
        out[base]     = textureData.data[ti];
        out[base + 1] = textureData.data[ti + 1];
        out[base + 2] = textureData.data[ti + 2];
        out[base + 3] = 255;
      } else {
        // Copy from linked pixel (already processed since we go right-to-left)
        const srcBase = (y * outWidth + same[x]) * 4;
        out[base]     = out[srcBase];
        out[base + 1] = out[srcBase + 1];
        out[base + 2] = out[srcBase + 2];
        out[base + 3] = 255;
      }
    }
  }

  // Draw alignment squares at the bottom center
  if (showGuides) {
    const squareSize = guideSize;
    const squareY = outHeight - squareSize - Math.round(squareSize * 0.5);
    const cx = Math.floor(outWidth / 2);
    const squareCenters = [cx - Math.floor(eyeSep / 2), cx + Math.floor(eyeSep / 2)];

    for (const sx of squareCenters) {
      const x0 = sx - Math.floor(squareSize / 2);
      const y0 = squareY;
      for (let dy = y0; dy < y0 + squareSize; dy++) {
        for (let ddx = x0; ddx < x0 + squareSize; ddx++) {
          if (ddx >= 0 && ddx < outWidth && dy >= 0 && dy < outHeight) {
            const base = (dy * outWidth + ddx) * 4;
            out[base]     = 0;
            out[base + 1] = 0;
            out[base + 2] = 0;
            out[base + 3] = 255;
          }
        }
      }
    }
  }

  return new ImageData(out, outWidth, outHeight);
}
