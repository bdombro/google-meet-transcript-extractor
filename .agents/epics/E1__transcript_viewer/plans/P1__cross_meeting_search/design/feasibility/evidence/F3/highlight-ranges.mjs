export function highlightRanges(source, terms) {
  const lowerSource = source.toLocaleLowerCase();
  const ranges = [];
  for (const originalTerm of terms) {
    const term = originalTerm.toLocaleLowerCase();
    if (!term) continue;
    let from = 0;
    while (from <= lowerSource.length - term.length) {
      const start = lowerSource.indexOf(term, from);
      if (start < 0) break;
      ranges.push({ start, end: start + term.length });
      from = start + term.length;
    }
  }
  ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  const merged = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }

  const parts = [];
  let cursor = 0;
  for (const range of merged) {
    if (range.start > cursor) {
      parts.push({ type: 'text', value: source.slice(cursor, range.start) });
    }
    parts.push({ type: 'mark', value: source.slice(range.start, range.end) });
    cursor = range.end;
  }
  if (cursor < source.length) {
    parts.push({ type: 'text', value: source.slice(cursor) });
  }
  if (parts.length === 0 && source) parts.push({ type: 'text', value: source });
  return parts;
}
