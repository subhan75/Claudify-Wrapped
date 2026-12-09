export const IDLE_GAP_MS = 30 * 60 * 1000;

/** One record per session. Gaps longer than 30 minutes are not counted as time spent. */
export function buildSessions(activity) {
  const times = new Map();
  for (const { sessionId, time, project } of activity) {
    if (!times.has(sessionId)) times.set(sessionId, { project, all: [] });
    times.get(sessionId).all.push(time);
  }
  return [...times]
    .map(([id, { project, all }]) => {
      all.sort((a, b) => a - b);
      let activeMs = 0;
      for (let i = 1; i < all.length; i += 1) {
        const gap = all[i] - all[i - 1];
        if (gap <= IDLE_GAP_MS) activeMs += gap;
      }
      return { id, project, start: all[0], end: all[all.length - 1], activeMs };
    })
    .sort((a, b) => a.start - b.start);
}
