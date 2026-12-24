import { useCallback, useRef, useState } from 'react';
import type { ArtifactItem, TrackedRepo } from '../types/github';
import {
  describeFileError,
  saveArtifact,
  shareArtifact,
  type DownloadContext,
  type FileRequest,
} from '../lib/fileActions';
import type { DirHandleWithPerms, UnzipFolderSettings } from '../lib/folderUnzip';

export interface ActiveDownload {
  key: string;
  name: string;
  received: number;
  /** -1 when the server did not announce the size. */
  total: number;
}

interface UseDownloadsOptions {
  settings: UnzipFolderSettings;
  directoryHandle: DirHandleWithPerms | null;
  trackedRepos: TrackedRepo[];
  onMessage: (message: string) => void;
}

export function useDownloads({
  settings,
  directoryHandle,
  trackedRepos,
  onMessage,
}: UseDownloadsOptions) {
  const [active, setActive] = useState<ActiveDownload[]>([]);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const controllers = useRef(new Map<string, AbortController>());

  const run = useCallback(
    async (action: typeof saveArtifact, artifact: ArtifactItem, request: FileRequest) => {
      const key = artifact.uid;
      if (controllers.current.has(key)) {
        onMessage('Ten plik jest już pobierany.');
        return;
      }
      const controller = new AbortController();
      controllers.current.set(key, controller);
      setBusyIds(new Set(controllers.current.keys()));
      const context: DownloadContext = {
        settings,
        directoryHandle,
        repoIsPrivate:
          trackedRepos.find((r) => r.fullName.toLowerCase() === artifact.repoFullName.toLowerCase())
            ?.private ?? false,
        signal: controller.signal,
        onProgress: (received, total) =>
          setActive((list) => [
            ...list.filter((item) => item.key !== key),
            { key, name: artifact.name, received, total },
          ]),
      };
      try {
        onMessage(await action(artifact, request, context));
      } catch (err) {
        onMessage(controller.signal.aborted ? 'Anulowano pobieranie.' : describeFileError(err));
      } finally {
        controllers.current.delete(key);
        setBusyIds(new Set(controllers.current.keys()));
        setActive((list) => list.filter((item) => item.key !== key));
      }
    },
    [settings, directoryHandle, trackedRepos, onMessage],
  );

  const download = useCallback(
    (artifact: ArtifactItem, request: FileRequest = {}) => run(saveArtifact, artifact, request),
    [run],
  );
  const share = useCallback(
    (artifact: ArtifactItem, request: FileRequest = {}) => run(shareArtifact, artifact, request),
    [run],
  );
  const cancel = useCallback((key: string) => controllers.current.get(key)?.abort(), []);

  return { active, busyIds, download, share, cancel };
}
