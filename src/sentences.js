const ABBREVIATIONS = new Set([
  'e.g',
  'i.e',
  'no',
  'etc',
  'vs',
  'cf',
  'al',
  'fig',
  'approx',
  'dept',
  'est',
]);
export function segmentSentences(text) {
  if (!text || text.trim().length === 0) return [];
  const sentences = [];
  let segStart = 0;
  let i = 0;
  const push = (start, end) => {
    const raw = text.slice(start, end);
    const trimmed = raw.trim();
    if (trimmed.length === 0) return;
    const lead = raw.length - raw.replace(/^\s+/, '').length;
    sentences.push({
      text: trimmed,
      char_start: start + lead,
    });
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      push(segStart, i);
      segStart = i + 1;
      i += 1;
      continue;
    }
    if (ch === '.' || ch === '!' || ch === '?') {
      let j = i + 1;
      while (j < text.length && (text[j] === ' ' || text[j] === '\t')) j += 1;
      const next = text[j];
      const hasSpace = j > i + 1;
      const nextStartsSentence =
        j >= text.length || (next !== undefined && /[A-Z0-9`]/.test(next));
      if (ch === '.') {
        const before = text.slice(segStart, i);
        const lastWordMatch = before.match(/([A-Za-z.]+)$/);
        const lastWord = (lastWordMatch ? lastWordMatch[1] : '')
          .toLowerCase()
          .replace(/\.$/, '');
        if (ABBREVIATIONS.has(lastWord)) {
          i += 1;
          continue;
        }
        if (!hasSpace && next !== undefined && /\w/.test(next)) {
          i += 1;
          continue;
        }
      }
      if (hasSpace && nextStartsSentence) {
        push(segStart, i + 1);
        segStart = j;
        i = j;
        continue;
      }
      if (j >= text.length) {
        push(segStart, i + 1);
        segStart = i + 1;
        i += 1;
        continue;
      }
    }
    i += 1;
  }
  if (segStart < text.length) push(segStart, text.length);
  return sentences;
}
