export const missingMedia = 'VIDEOCAT_MEDIA_NOT_FOUND';

export class RelinkCancelled extends Error {}

export function createMediaResolver<T>(
  inspect: (path: string) => Promise<T>,
  choose: (path: string) => Promise<string | null>,
) {
  const resolved = new Map<string, { path: string; media: T }>();
  return async (path: string) => {
    const cached = resolved.get(path);
    if (cached) return cached;
    let result: { path: string; media: T };
    try {
      result = { path, media: await inspect(path) };
    } catch (error) {
      if (error !== missingMedia) throw error;
      const replacement = await choose(path);
      if (!replacement) throw new RelinkCancelled();
      result = { path: replacement, media: await inspect(replacement) };
    }
    resolved.set(path, result);
    return result;
  };
}
