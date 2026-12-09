import fs from 'node:fs';
import readline from 'node:readline';

const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/**
 * Streams a JSON Lines file, one object at a time. Never throws for bad data:
 * unreadable files and malformed lines are counted in `problems`.
 */
export async function readJsonl(file, problems, onEntry) {
  let input;
  try {
    input = fs.createReadStream(file, { encoding: 'utf8' });
    // Opening errors surface on the stream; wait for them before reading lines.
    await new Promise((resolve, reject) => input.once('open', resolve).once('error', reject));
    for await (const raw of readline.createInterface({ input, crlfDelay: Infinity })) {
      const line = stripBom(raw).trim();
      if (!line) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        problems.malformedLines += 1;
        continue;
      }
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) onEntry(entry);
      else problems.malformedLines += 1;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') problems.unreadableFiles += 1;
  } finally {
    // Closing is asynchronous: wait, or Windows still sees the file as in use.
    if (input && !input.closed) {
      await new Promise((resolve) => input.once('close', resolve).destroy());
    }
  }
}

/** Reads one JSON file; null when it is missing, unreadable or invalid. */
export function readJson(file, problems) {
  try {
    return JSON.parse(stripBom(fs.readFileSync(file, 'utf8')));
  } catch (error) {
    if (error instanceof SyntaxError) problems.malformedLines += 1;
    else if (error.code !== 'ENOENT') problems.unreadableFiles += 1;
    return null;
  }
}
