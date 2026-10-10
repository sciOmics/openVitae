/** The browser's barcode reader (Chromium on Android has it; Safari doesn't yet). */

export type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
export type DetectorClass = new (options: { formats: string[] }) => Detector;

export function detectorClass(): DetectorClass | null {
  if (typeof window === "undefined" || !("mediaDevices" in navigator)) return null;
  return (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector ?? null;
}

/** Whether this browser can scan barcodes with the camera. */
export function canScan(): boolean {
  return detectorClass() !== null;
}
