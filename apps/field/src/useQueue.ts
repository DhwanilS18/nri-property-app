import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { flushQueue, onQueueChange, pendingCount } from './queue';

/** Number of photos waiting to upload; retries every 20 seconds and on resume. */
export function usePhotoQueue(): number {
  const [n, setN] = useState(pendingCount());
  useEffect(() => {
    const off = onQueueChange(setN);
    const timer = setInterval(() => {
      if (pendingCount() > 0) void flushQueue();
    }, 20_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void flushQueue();
    });
    void flushQueue();
    return () => {
      off();
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  return n;
}
