import { invoke } from '@tauri-apps/api/core';
import { useEffect, useMemo, useRef, useState } from 'react';

const maxEntries = 100;

export function useThumbnails(clips: readonly { path: string }[]) {
  const cache = useRef(new Map<string, Promise<string | null>>());
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const [images, setImages] = useState<Record<string, string>>({});
  const sources = useMemo(() => JSON.stringify([...new Set(clips.map(clip => clip.path))].sort()), [clips]);

  useEffect(() => {
    let active = true;
    const paths: string[] = JSON.parse(sources);
    const visiblePaths = new Set(paths);
    setImages(current => Object.fromEntries(
      Object.entries(current).filter(([path]) => visiblePaths.has(path)),
    ));
    async function load() {
      for (const path of paths) {
        if (!active) return;
        let request = cache.current.get(path);
        if (!request) {
          request = pending.current.then(async () => {
            const bytes = await invoke<number[]>('read_thumbnail', { path });
            return 'data:image/jpeg;base64,' + btoa(String.fromCharCode(...bytes));
          }).catch(() => null);
          pending.current = request;
          cache.current.set(path, request);
          if (cache.current.size > maxEntries) {
            const oldest = cache.current.keys().next().value;
            if (oldest !== undefined) cache.current.delete(oldest);
          }
        }
        const image = await request;
        if (!image) {
          if (cache.current.get(path) === request) cache.current.delete(path);
        } else if (active) {
          setImages(current => current[path] === image ? current : { ...current, [path]: image });
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [sources]);

  return images;
}
