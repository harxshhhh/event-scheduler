
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { generateOccurrences } = require('../src/recurrence/generateOccurrences');

test('daily recurrence generates the requested number of occurrences', () => {
  const result = generateOccurrences(
    '2026-12-01T09:00:00',
    '2026-12-01T10:00:00',
    'daily',
    3
  );

  assert.equal(result.length, 3);
  assert.equal(result[0].occurrence_number, 1);
  assert.equal(result[1].occurrence_number, 2);
  assert.equal(result[2].occurrence_number, 3);

  assert.equal(result[1].requested_window_start.getDate(), 2);
  assert.equal(result[2].requested_window_start.getDate(), 3);
});

test('weekly recurrence generates occurrences seven days apart', () => {
  const result = generateOccurrences(
    '2026-12-01T09:00:00',
    '2026-12-01T10:00:00',
    'weekly',
    3
  );

  assert.equal(result.length, 3);
  assert.equal(result[1].requested_window_start.getDate(), 8);
  assert.equal(result[2].requested_window_start.getDate(), 15);
});

test('recurrence count must be between 1 and 10', () => {
  assert.throws(
    () => generateOccurrences('2026-12-01T09:00:00', '2026-12-01T10:00:00', 'daily', 0),
    /Repeat count/
  );

  assert.throws(
    () => generateOccurrences('2026-12-01T09:00:00', '2026-12-01T10:00:00', 'daily', 11),
    /Repeat count/
  );
});

test('unsupported recurrence frequency is rejected', () => {
  assert.throws(
    () => generateOccurrences('2026-12-01T09:00:00', '2026-12-01T10:00:00', 'monthly', 3),
    /Frequency/
  );
});
