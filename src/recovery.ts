const prefix = 'videocat.recovery.';

export type Draft = {
  id: string;
  source?: string;
  updated: number;
  project: object;
};

export function writeDraft(storage: Storage, draft: Draft) {
  storage.setItem(prefix + draft.id, JSON.stringify(draft));
}

export function removeDraft(storage: Storage, id: string) {
  storage.removeItem(prefix + id);
}

export function readDrafts(storage: Storage): Draft[] {
  const drafts: Draft[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const draft = JSON.parse(storage.getItem(key) ?? 'null');
      if (draft && key === prefix + draft.id && Number.isFinite(draft.updated) &&
          (draft.source === undefined || typeof draft.source === 'string') &&
          draft.project && typeof draft.project === 'object') {
        drafts.push(draft);
      }
    } catch {
      // A damaged record must not prevent recovery of other projects.
    }
  }
  return drafts.sort((a, b) => b.updated - a.updated);
}
