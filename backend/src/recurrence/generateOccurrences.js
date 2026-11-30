
function generateOccurrences(start, end, frequency, count) {
  if (!['daily', 'weekly'].includes(frequency)) {
    throw new Error('Frequency must be daily or weekly');
  }

  if (!Number.isInteger(count) || count < 1 || count > 10) {
    throw new Error('Repeat count must be between 1 and 10');
  }

  const intervalDays = frequency === 'daily' ? 1 : 7;

  const occurrences = [];

  for (let i = 0; i < count; i++) {
    const occurrenceStart = new Date(start);
    const occurrenceEnd = new Date(end);

    occurrenceStart.setDate(
      occurrenceStart.getDate() + i * intervalDays
    );

    occurrenceEnd.setDate(
      occurrenceEnd.getDate() + i * intervalDays
    );

    occurrences.push({
      requested_window_start: occurrenceStart,
      requested_window_end: occurrenceEnd,
      occurrence_number: i + 1,
    });
  }

  return occurrences;
}

module.exports = { generateOccurrences };
