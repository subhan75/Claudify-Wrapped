// The same prompt is usually in history.jsonl and in a transcript. Some are in
// only one: transcripts get deleted, and not every client writes history.

const SAME_TEXT_WINDOW = 10 * 60 * 1000;
const SAME_SESSION_WINDOW = 5 * 1000;

const normalise = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();

function groupBy(records, keyOf) {
  const groups = new Map();
  for (const record of records) {
    const key = keyOf(record);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  return groups;
}

function takeNearest(candidates, time, window, accept = () => true) {
  let best = null;
  for (const candidate of candidates ?? []) {
    const distance = Math.abs(candidate.time - time);
    if (!candidate.inHistory && accept(candidate) && distance <= window && (!best || distance < Math.abs(best.time - time))) {
      best = candidate;
    }
  }
  return best;
}

export function mergePrompts(history, transcriptPrompts) {
  const merged = transcriptPrompts.map((prompt) => ({ ...prompt, inTranscript: true, inHistory: false }));
  const byText = groupBy(merged, (record) => normalise(record.text));
  const bySession = groupBy(merged, (record) => record.sessionId);

  const unmatched = [];
  for (const entry of history) {
    const match = takeNearest(byText.get(normalise(entry.text)), entry.time, SAME_TEXT_WINDOW);
    if (match) match.inHistory = true;
    else unmatched.push(entry);
  }
  // Second pass: with pasted content the two sources can hold different text.
  for (const entry of unmatched) {
    const match = takeNearest(
      bySession.get(entry.sessionId),
      entry.time,
      SAME_SESSION_WINDOW,
      (candidate) => entry.hasPaste || candidate.hasPaste,
    );
    if (match) match.inHistory = true;
    else merged.push({ ...entry, entrypoint: null, inTranscript: false, inHistory: true });
  }
  return merged.sort((a, b) => a.time - b.time);
}
