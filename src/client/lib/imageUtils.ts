const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.85;

/**
 * Resizes and compresses a user-uploaded screenshot (PNG/JPEG/WebP) to a compact JPEG data URL
 * so mobile uploads are fast and stay well within Worker payload limits.
 */
export async function compressScreenshotToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file (PNG, JPEG, or WebP).");
  }

  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let cleanup: (() => void) | null = null;

  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    width = bitmap.width;
    height = bitmap.height;
    drawSource = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode the selected image."));
      el.src = objectUrl;
    });
    width = img.naturalWidth;
    height = img.naturalHeight;
    drawSource = img;
    cleanup = () => URL.revokeObjectURL(objectUrl);
  }

  try {
    if (!width || !height) {
      throw new Error("Selected image has invalid dimensions.");
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas image processing is unavailable in this browser.");
    }

    // Fill solid dark background before drawing in case PNG has transparency
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  } finally {
    cleanup?.();
  }
}
