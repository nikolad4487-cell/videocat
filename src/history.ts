export type History<T> = {
  past: T[];
  current: T;
  future: T[];
  group?: string;
};

const limit = 100;

export function createHistory<T>(current: T): History<T> {
  return { past: [], current, future: [] };
}

export function record<T>(history: History<T>, current: T, group?: string): History<T> {
  if (Object.is(history.current, current)) return history;
  const merge = group !== undefined && group === history.group;
  const past = merge ? history.past : [...history.past, history.current].slice(-limit);
  return { past, current, future: [], group };
}

export function undo<T>(history: History<T>): History<T> {
  if (!history.past.length) return history;
  return {
    past: history.past.slice(0, -1),
    current: history.past[history.past.length - 1],
    future: [history.current, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  if (!history.future.length) return history;
  const [current, ...future] = history.future;
  return { past: [...history.past, history.current], current, future };
}
