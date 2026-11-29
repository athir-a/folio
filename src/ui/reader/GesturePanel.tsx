import { useEffect, useRef, useState } from 'react';
import { WaveDetector } from '../../lib/waveDetector';

type Status = 'starting' | 'watching' | 'blocked' | 'unsupported';

/**
 * Watches the webcam while reading and turns the page when you wave:
 * sweep your hand to the left for the next page, to the right to go back.
 * The camera feed is never shown; only a note appears if the camera can't be used.
 */
export function GesturePanel({ onNext, onPrev }: { onNext: () => void; onPrev: () => void }) {
  const [status, setStatus] = useState<Status>('starting');
  // the detector outlives renders, so it reads the latest handlers through a ref
  const handlers = useRef({ onNext, onPrev });
  handlers.current = { onNext, onPrev };

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('unsupported');
      return;
    }
    let stopped = false;
    const detector = new WaveDetector((dir) => {
      if (dir === 'left') handlers.current.onNext();
      else handlers.current.onPrev();
    });
    detector
      .start()
      .then(() => {
        if (stopped) return detector.stop();
        setStatus('watching');
      })
      .catch((err) => {
        console.warn('camera unavailable', err);
        if (!stopped) setStatus('blocked');
      });
    return () => {
      stopped = true;
      detector.stop();
    };
  }, []);

  if (status !== 'blocked' && status !== 'unsupported') return null;
  return (
    <p className="gesture-note" role="status">
      {status === 'blocked' ? 'Camera blocked. Allow it in your browser to turn pages by waving' : 'This browser has no camera access'}
    </p>
  );
}
