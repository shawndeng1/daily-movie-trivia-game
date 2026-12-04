import type { Executor } from "./db";

type Viewer<T> = {
  user: string;
  resolve: (result: T) => void;
  reject: (error: unknown) => void;
};

// Each batch starts its query after all its viewers arrived. New requests may
// queue during that query, but cannot reuse an earlier database snapshot.
export function createReportBatch<T>() {
  const pending = new WeakMap<Executor, Map<string, Viewer<T>[]>>();
  return function read(
    db: Executor,
    key: string,
    user: string,
    fetchPage: (users: string[]) => Promise<(viewer: string) => T>,
  ): Promise<T> {
    const pages = pending.get(db) ?? new Map<string, Viewer<T>[]>();
    pending.set(db, pages);
    return new Promise((resolve, reject) => {
      const viewer = { user, resolve, reject };
      const current = pages.get(key);
      if (current) {
        current.push(viewer);
        return;
      }
      const waiting = [viewer];
      pages.set(key, waiting);
      setTimeout(async () => {
        while (waiting.length) {
          const batch = waiting.splice(0, 128);
          try {
            const forViewer = await fetchPage([
              ...new Set(batch.map((v) => v.user)),
            ]);
            for (const v of batch) v.resolve(forViewer(v.user));
          } catch (error) {
            for (const v of batch) v.reject(error);
          }
        }
        pages.delete(key);
      }, 5);
    });
  };
}
