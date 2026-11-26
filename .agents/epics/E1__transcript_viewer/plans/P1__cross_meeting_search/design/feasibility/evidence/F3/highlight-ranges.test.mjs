import assert from 'node:assert/strict';
import test from 'node:test';

import { highlightRanges } from './highlight-ranges.mjs';

test('preserves source text while identifying case-insensitive ranges', () => {
  const source = 'Maya said Retry at Café Retry.';
  const parts = highlightRanges(source, ['maya', 'retry', 'café']);
  assert.equal(parts.map((part) => part.value).join(''), source);
  assert.deepEqual(parts.filter((part) => part.type === 'mark').map((part) => part.value), [
    'Maya',
    'Retry',
    'Café',
    'Retry',
  ]);
});

test('merges overlap without nesting marks', () => {
  const parts = highlightRanges('failure injection', ['failure', 'failure injection', 'injection']);
  assert.deepEqual(parts, [{ type: 'mark', value: 'failure injection' }]);
});

test('treats hostile markup as ordinary source text', () => {
  const source = '<img src=x onerror="window.pwned=1"> <script>window.pwned=2</script>';
  const parts = highlightRanges(source, ['img', 'script']);
  assert.equal(parts.map((part) => part.value).join(''), source);
  assert.equal(parts.some((part) => part.type !== 'text' && part.type !== 'mark'), false);
});

test('handles empty and Unicode terms safely', () => {
  assert.deepEqual(highlightRanges('plain', []), [{ type: 'text', value: 'plain' }]);
  assert.deepEqual(highlightRanges('🌱 café 🌱', ['🌱', 'café']), [
    { type: 'mark', value: '🌱' },
    { type: 'text', value: ' ' },
    { type: 'mark', value: 'café' },
    { type: 'text', value: ' ' },
    { type: 'mark', value: '🌱' },
  ]);
});
