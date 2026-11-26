function readQuoted(source, start) {
  let value = '';
  let escaped = false;
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index];
    if (escaped) {
      value += character;
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '"') {
      return { value, next: index + 1 };
    }
    value += character;
  }
  return { value, next: source.length };
}

export function parseQuery(source) {
  const terms = [];
  let cursor = 0;
  while (cursor < source.length) {
    while (/\s/.test(source[cursor] ?? '')) cursor += 1;
    if (cursor >= source.length) break;

    const rest = source.slice(cursor);
    const speakerPrefix = /^speaker:/i.exec(rest);
    if (speakerPrefix) {
      cursor += speakerPrefix[0].length;
      if (source[cursor] === '"') {
        const quoted = readQuoted(source, cursor);
        if (quoted.value.trim()) {
          terms.push({ kind: 'speaker', value: quoted.value.trim(), phrase: true });
        }
        cursor = quoted.next;
        continue;
      }
      const value = source.slice(cursor).match(/^\S*/)?.[0] ?? '';
      if (value.trim()) {
        terms.push({ kind: 'speaker', value, phrase: false });
      }
      cursor += value.length;
      continue;
    }

    if (source[cursor] === '"') {
      const quoted = readQuoted(source, cursor);
      terms.push({ kind: 'text', value: quoted.value, phrase: true });
      cursor = quoted.next;
      continue;
    }

    const value = source.slice(cursor).match(/^\S+/)?.[0] ?? '';
    terms.push({ kind: 'text', value, phrase: false });
    cursor += value.length;
  }
  return terms;
}

export function buildDisplayTurns(entries, mergeSameSpeaker) {
  const turns = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const speaker = entry?.speaker?.trim() || 'Unknown';
    const text = entry?.text?.trim() || '';
    if (!text) continue;
    const previous = turns.at(-1);
    if (mergeSameSpeaker && previous?.speaker === speaker) {
      previous.text += ` ${text}`;
      continue;
    }
    turns.push({
      key: entry.id || `${entry.timestamp || 'unknown'}_${index}`,
      speaker,
      text,
      timestamp: entry.timestamp || '',
      entryIndex: index,
    });
  }
  return turns;
}

function includesIgnoreCase(value, term) {
  return value.toLocaleLowerCase().includes(term.toLocaleLowerCase());
}

function meetingMetadata(meeting) {
  return [meeting.title, meeting.meetingCode, meeting.url]
    .filter((value) => typeof value === 'string')
    .join(' ');
}

export function searchMeetings(meetings, query, options = {}) {
  const terms = parseQuery(query);
  if (terms.length === 0) return [];
  const mergeSameSpeaker = options.mergeSameSpeaker ?? true;
  const scope = options.scope instanceof Set ? options.scope : null;

  return meetings
    .filter((meeting) => !scope || scope.size === 0 || scope.has(meeting.id))
    .map((meeting) => {
      const turns = buildDisplayTurns(meeting.entries || [], mergeSameSpeaker);
      const speakerTerms = terms.filter((term) => term.kind === 'speaker');
      const textTerms = terms.filter((term) => term.kind === 'text');
      const metadata = meetingMetadata(meeting);
      const matches = turns.filter((turn) => {
        const speakersMatch = speakerTerms.every((term) =>
          includesIgnoreCase(turn.speaker, term.value),
        );
        const textsMatch = textTerms.every((term) =>
          [turn.speaker, turn.text, metadata].some((field) =>
            includesIgnoreCase(field, term.value),
          ),
        );
        const hasDirectTurnMatch =
          textTerms.length === 0 ||
          textTerms.some((term) =>
            [turn.speaker, turn.text].some((field) =>
              includesIgnoreCase(field, term.value),
            ),
          );
        return speakersMatch && textsMatch && hasDirectTurnMatch;
      });
      const metadataMatch =
        speakerTerms.length === 0 &&
        matches.length === 0 &&
        textTerms.length > 0 &&
        textTerms.every((term) => includesIgnoreCase(metadata, term.value));
      return {
        meeting,
        turns: matches,
        metadataMatch,
        matchCount: matches.length,
      };
    })
    .filter((result) => result.metadataMatch || result.matchCount > 0)
    .sort((left, right) => {
      const rightTime = Date.parse(right.meeting.startedAt || '') || 0;
      const leftTime = Date.parse(left.meeting.startedAt || '') || 0;
      return rightTime - leftTime;
    });
}
