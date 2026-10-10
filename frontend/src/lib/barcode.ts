/** Reading product barcodes with the camera: with the browser's own reader where it has one
 * that reads them (Chromium on Android with Google's services), and otherwise with ZXing compiled
 * to WebAssembly, served by this app and loaded the first time it's needed. */

export type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
};

// The barcodes on packets: EAN and UPC.
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"] as const;

/** Whether this browser can scan barcodes: it can open a camera and run WebAssembly. */
export function canScan(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof WebAssembly === "object"
  );
}

async function nativeReader(): Promise<DetectorClass | null> {
  const native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  try {
    // Without Google's services (GrapheneOS, say) it's there but reads nothing.
    const formats = (await native?.getSupportedFormats?.()) ?? [];
    return native && formats.includes("ean_13") ? native : null;
  } catch {
    return null;
  }
}

/** A reader for the barcodes on packets. */
export async function loadDetector(): Promise<Detector> {
  const Native = await nativeReader();
  if (Native) return new Native({ formats: [...FORMATS] });
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import("barcode-detector/ponyfill"),
    import("zxing-wasm/reader/zxing_reader.wasm?url"),
  ]);
  // The WebAssembly comes from this server, not the package's default CDN.
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path),
    },
  });
  return new BarcodeDetector({ formats: [...FORMATS] });
}
