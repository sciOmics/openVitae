import { Alert, Modal, Stack, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { detectorClass } from "../../lib/barcode";

/** Reads a food's barcode with the camera; the camera stops as soon as it's closed. */
export function BarcodeScanner({
  opened,
  onCode,
  onClose,
}: {
  opened: boolean;
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title="Scan a barcode">
      {opened && <Camera onCode={onCode} />}
    </Modal>
  );
}

function Camera({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const reported = useRef(onCode);
  useEffect(() => {
    reported.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const Detector = detectorClass();
    async function start() {
      if (!Detector) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      } catch {
        setError("The camera couldn't be opened. Allow it for this site, or type the barcode.");
        return;
      }
      if (stopped || !video.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const detector = new Detector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
      const scan = async () => {
        if (stopped || !video.current) return;
        try {
          const codes = await detector.detect(video.current);
          const code = codes.find((c) => /^\d{6,14}$/.test(c.rawValue));
          if (code) {
            reported.current(code.rawValue);
            return;
          }
        } catch {
          // A frame that couldn't be read: try the next.
        }
        timer = window.setTimeout(scan, 250);
      };
      void scan();
    }
    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <Stack gap="xs">
      {error ? (
        <Alert color="red">{error}</Alert>
      ) : (
        <video ref={video} playsInline muted style={{ width: "100%", borderRadius: 8, background: "black" }} />
      )}
      <Text size="xs" c="dimmed">
        Hold the barcode inside the picture; it's read as soon as it's sharp.
      </Text>
    </Stack>
  );
}
