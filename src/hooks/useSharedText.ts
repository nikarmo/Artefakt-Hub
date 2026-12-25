import { useEffect, useRef } from 'react';
import { isNativeCapacitorApp } from '../lib/apiBase';
import { ArtefaktNative } from '../lib/nativeBridge';
import { takeSharedTextFromAddress } from '../lib/sharedLink';

/** Reports text sent with "Share" from another app. */
export function useSharedText(onShared: (text: string) => void): void {
  const handler = useRef(onShared);
  useEffect(() => {
    handler.current = onShared;
  });

  useEffect(() => {
    if (!isNativeCapacitorApp()) {
      const text = takeSharedTextFromAddress();
      if (text) handler.current(text);
      return;
    }
    const take = () =>
      ArtefaktNative.takeSharedText()
        .then(({ text }) => {
          if (text) handler.current(text);
        })
        .catch(() => {});
    void take();
    const listener = ArtefaktNative.addListener('textShared', () => void take());
    return () => void listener.then((handle) => handle.remove()).catch(() => {});
  }, []);
}
