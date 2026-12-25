import { useEffect, useRef } from 'react';
import { isNativeCapacitorApp } from '../lib/apiBase';
import { ArtefaktNative } from '../lib/nativeBridge';
import { findSharedRepo, takeSharedTextFromAddress, type SharedRepo } from '../lib/sharedLink';

/** Reports text sent with "Share" from another app; null when it has no repository address. */
export function useSharedRepo(onShared: (repo: SharedRepo | null) => void): void {
  const handler = useRef(onShared);
  useEffect(() => {
    handler.current = onShared;
  });

  useEffect(() => {
    if (!isNativeCapacitorApp()) {
      const text = takeSharedTextFromAddress();
      if (text) handler.current(findSharedRepo(text));
      return;
    }
    const take = () =>
      ArtefaktNative.takeSharedText()
        .then(({ text }) => {
          if (text) handler.current(findSharedRepo(text));
        })
        .catch(() => {});
    void take();
    const listener = ArtefaktNative.addListener('textShared', () => void take());
    return () => void listener.then((handle) => handle.remove()).catch(() => {});
  }, []);
}
