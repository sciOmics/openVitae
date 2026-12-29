/** Photos are kept at most this many pixels on their longer side: plenty to look back at, and a
 * few hundred KB rather than several MB. */
export const MAX_SIDE = 1600;
const QUALITY = 0.82;

/** The size to draw a photo at: within ``max`` on its longer side, never enlarged. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A photo from the camera or library as a resized JPEG. Drawing it anew leaves behind
 * everything the camera wrote into it, such as where it was taken; the phone's orientation
 * is applied first, so it comes out the right way up. */
export async function resizedJpeg(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser can't resize photos");
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob) throw new Error("The photo couldn't be read");
    return blob;
  } finally {
    bitmap.close();
  }
}
