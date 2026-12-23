import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { t } from '../i18n/i18n';

type Props = {
  onFound: (code: string) => void; // called once with the barcode text
  onClose: () => void;
};

// A full-screen camera view that reads a barcode.
// It uses the phone's back camera and the ZXing library, which works
// on Android and iPhone and needs no internet.
export function BarcodeScanner({ onFound, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  // Keep the latest onFound in a ref, so the camera does not restart
  // every time the parent screen redraws.
  const onFoundRef = useRef(onFound);
  onFoundRef.current = onFound;

  useEffect(() => {
    const reader = new BrowserMultiFormatReader();
    let controls: IScannerControls | undefined;
    let stopped = false;

    reader
      .decodeFromConstraints(
        // "environment" means the back camera.
        { video: { facingMode: 'environment' } },
        videoRef.current!,
        (result) => {
          // This runs for every camera frame. result is empty until a code is seen.
          if (result && !stopped) {
            stopped = true;
            controls?.stop();
            navigator.vibrate?.(80); // a small buzz so you know it worked
            onFoundRef.current(result.getText());
          }
        },
      )
      .then((c) => {
        controls = c;
        if (stopped) c.stop(); // the panel was closed while the camera was starting
      })
      .catch(() => setError(t('Could not open the camera. Allow camera access, or type the barcode below.')));

    // When the panel closes, switch the camera off.
    return () => {
      stopped = true;
      controls?.stop();
    };
  }, []);

  return (
    <div className="scanner">
      <div className="scanner-top">
        <strong>{t('Scan barcode')}</strong>
        <button type="button" className="link-button light" onClick={onClose}>
          {t('Close')}
        </button>
      </div>

      <div className="scanner-view">
        <video ref={videoRef} muted playsInline />
        {/* The box in the middle shows where to hold the barcode. */}
        <div className="scanner-frame" />
      </div>

      <p className="scanner-help">{error || t('Hold the barcode inside the box.')}</p>

      {/* For when the camera can't read it: type the numbers instead. */}
      <form
        className="scanner-type"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) onFound(typed.trim());
        }}
      >
        <input
          data-scan
          inputMode="numeric"
          placeholder={t('Or type the numbers')}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="primary-button" disabled={!typed.trim()}>
          {t('Use')}
        </button>
      </form>
    </div>
  );
}
