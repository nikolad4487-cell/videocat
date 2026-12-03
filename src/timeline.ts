export type DropSide = 'before' | 'after';

export function moveClip<T extends { id: string }>(
  clips: readonly T[], sourceId: string, targetId: string, side: DropSide,
) {
  const from = clips.findIndex(clip => clip.id === sourceId);
  const target = clips.findIndex(clip => clip.id === targetId);
  if (from < 0 || target < 0 || from === target) return;
  const insertion = target + (side === 'after' ? 1 : 0);
  const index = insertion > from ? insertion - 1 : insertion;
  if (index === from) return;
  const next = [...clips];
  const [clip] = next.splice(from, 1);
  next.splice(index, 0, clip);
  return { clips: next, index };
}

export function duplicateClip<T extends { id: string }>(clips: readonly T[], index: number, id: string) {
  const source = clips[index];
  if (!source || clips.length >= 100 || clips.some(clip => clip.id === id)) return;
  const next = [...clips];
  next.splice(index + 1, 0, { ...source, id });
  return { clips: next, index: index + 1 };
}
