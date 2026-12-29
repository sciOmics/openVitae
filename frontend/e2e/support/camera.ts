/**
 * A camera filming a packet's barcode, for scanning without a camera: an EAN-13 drawn on a
 * canvas and streamed as video. Pass it to `page.addInitScript` with the 13 digits. The
 * browser's own barcode reader is taken away, so the app's WebAssembly one reads it.
 */
export function filmBarcode(code: string) {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const R = L.map((bits) => [...bits].map((bit) => (bit === "0" ? "1" : "0")).join(""));
  const G = R.map((bits) => [...bits].reverse().join(""));
  // The first digit sets which of the left six use the G patterns.
  const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const digits = [...code].map(Number);
  let bits = "101";
  for (let i = 1; i <= 6; i += 1) bits += (PARITY[digits[0]][i - 1] === "L" ? L : G)[digits[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i += 1) bits += R[digits[i]];
  bits += "101";

  const module = 4;
  const quiet = 12 * module;
  const canvas = document.createElement("canvas");
  canvas.width = bits.length * module + 2 * quiet;
  canvas.height = 200;
  const context = canvas.getContext("2d")!;
  const draw = () => {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#000";
    [...bits].forEach((bit, i) => {
      if (bit === "1") context.fillRect(quiet + i * module, 20, module, 160);
    });
  };
  draw();
  setInterval(draw, 100); // fresh frames, as a camera sends
  Object.defineProperty(window, "BarcodeDetector", { value: undefined, configurable: true });
  // WebKit doesn't keep a replaced navigator.mediaDevices.getUserMedia, and may have no
  // mediaDevices at all: put the fake where it looks.
  const camera = async () => canvas.captureStream(10);
  if (navigator.mediaDevices) {
    MediaDevices.prototype.getUserMedia = camera;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: camera, configurable: true });
  } else {
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: camera }, configurable: true });
  }
}
