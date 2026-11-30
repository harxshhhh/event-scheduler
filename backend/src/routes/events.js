
const { Router } = require('express');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { generateOccurrences } = require('../recurrence/generateOccurrences');

const router = Router();

const WORK_START = '09:00';
const WORK_END = '17:00';

function isWithinOfficeHours(isoTimestamp) {
  const date = new Date(isoTimestamp);
  const timeStr = date.toTimeString().slice(0, 5);

  return timeStr >= WORK_START && timeStr <= WORK_END;
}

router.post('/events', requireAuth, async (req, res) => {
  const {
    title,
    duration_minutes,
    requested_window_start,
    requested_window_end,
    required_capacity,
    priority,
    participants,
    recurrence_frequency,
    recurrence_count,
  } = req.body;

  if (
    !title ||
    !duration_minutes ||
    !requested_window_start ||
    !requested_window_end ||
    !required_capacity
  ) {
    return res.status(400).json({
      message: 'title, duration_minutes, requested_window_start, requested_window_end and required_capacity are required',
    });
  }

  if (duration_minutes <= 0) {
    return res.status(400).json({
      message: 'duration_minutes must be positive',
    });
  }

  if (required_capacity <= 0) {
    return res.status(400).json({
      message: 'required_capacity must be positive',
    });
  }

  // Priority: 1 = low, 2 = normal, 3 = high
  const eventPriority =
    priority === undefined || priority === null || priority === ''
      ? 2
      : Number(priority);

  if (![1, 2, 3].includes(eventPriority)) {
    return res.status(400).json({
      message: 'priority must be 1 (low), 2 (normal) or 3 (high)',
    });
  }

  // Validate recurrence settings.
  if (
    recurrence_frequency !== undefined &&
    !['daily', 'weekly'].includes(recurrence_frequency)
  ) {
    return res.status(400).json({
      message: 'recurrence_frequency must be daily or weekly',
    });
  }

  if (
    recurrence_frequency === undefined &&
    recurrence_count !== undefined
  ) {
    return res.status(400).json({
      message: 'recurrence_count requires a recurrence_frequency',
    });
  }

  if (
    recurrence_frequency !== undefined &&
    (!Number.isInteger(recurrence_count) ||
      recurrence_count < 1 ||
      recurrence_count > 10)
  ) {
    return res.status(400).json({
      message: 'recurrence_count must be an integer between 1 and 10',
    });
  }

  const startDate = new Date(requested_window_start);
  const endDate = new Date(requested_window_end);

  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime())
  ) {
    return res.status(400).json({
      message: 'Invalid event date or time',
    });
  }

  if (startDate >= endDate) {
    return res.status(400).json({
      message: 'requested_window_start must be before requested_window_end',
    });
  }

  if (
    !isWithinOfficeHours(requested_window_start) ||
    !isWithinOfficeHours(requested_window_end)
  ) {
    return res.status(400).json({
      message: `Requested window must fall within office hours (${WORK_START}-${WORK_END})`,
    });
  }

  const windowMinutes = (endDate - startDate) / 60000;

  if (duration_minutes > windowMinutes) {
    return res.status(400).json({
      message: `duration_minutes (${duration_minutes}) cannot be longer than the requested window (${windowMinutes} minutes)`,
    });
  }

  // Generate occurrences. A normal event has one occurrence.
  let occurrences;

  try {
    if (recurrence_frequency) {
      occurrences = generateOccurrences(
        requested_window_start,
        requested_window_end,
        recurrence_frequency,
        recurrence_count
      );
    } else {
      occurrences = [{
        requested_window_start: startDate,
        requested_window_end: endDate,
        occurrence_number: 1,
      }];
    }
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }

  // Validate every generated occurrence.
  for (const occurrence of occurrences) {
    if (
      !isWithinOfficeHours(occurrence.requested_window_start) ||
      !isWithinOfficeHours(occurrence.requested_window_end)
    ) {
      return res.status(400).json({
        message: 'All recurring occurrences must fall within office hours',
      });
    }
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const createdEvents = [];

    // Create the original event first.
    const eventResult = await client.query(
      `INSERT INTO events
        (
          title,
          duration_minutes,
          requested_window_start,
          requested_window_end,
          required_capacity,
          created_by,
          priority,
          recurrence_frequency,
          recurrence_count,
          occurrence_number
        )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        title,
        duration_minutes,
        occurrences[0].requested_window_start,
        occurrences[0].requested_window_end,
        required_capacity,
        req.user.userId,
        eventPriority,
        recurrence_frequency || null,
        recurrence_frequency ? recurrence_count : null,
        recurrence_frequency ? 1 : null,
      ]
    );

    const originalEvent = eventResult.rows[0];
    createdEvents.push(originalEvent);

    // Create the remaining occurrences.
    for (const occurrence of occurrences.slice(1)) {
      const result = await client.query(
        `INSERT INTO events
          (
            title,
            duration_minutes,
            requested_window_start,
            requested_window_end,
            required_capacity,
            created_by,
            priority,
            recurrence_series_id,
            occurrence_number
          )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          title,
          duration_minutes,
          occurrence.requested_window_start,
          occurrence.requested_window_end,
          required_capacity,
          req.user.userId,
          eventPriority,
          originalEvent.id,
          occurrence.occurrence_number,
        ]
      );

      createdEvents.push(result.rows[0]);
    }

    // Add the same participants to every occurrence.
    if (Array.isArray(participants)) {
      for (const event of createdEvents) {
        for (const participant of participants) {
          await client.query(
            `INSERT INTO event_participants
              (event_id, user_id, is_mandatory)
             VALUES ($1, $2, $3)`,
            [
              event.id,
              participant.user_id,
              !!participant.is_mandatory,
            ]
          );
        }
      }
    }

    await client.query('COMMIT');

    res.status(201).json({
      event: originalEvent,
      occurrences: createdEvents,
      totalOccurrences: createdEvents.length,
      participants: participants || [],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);

    res.status(500).json({
      message: 'Failed to create event',
    });
  } finally {
    client.release();
  }
});

router.get('/events', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM events ORDER BY created_at DESC'
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: 'Failed to fetch events',
    });
  }
});

router.get('/events/:id', requireAuth, async (req, res) => {
  try {
    const eventResult = await pool.query(
      'SELECT * FROM events WHERE id = $1',
      [req.params.id]
    );

    if (eventResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Event not found',
      });
    }

    const participantsResult = await pool.query(
      `SELECT u.id, u.name, u.email, ep.is_mandatory
       FROM event_participants ep
       JOIN users u ON u.id = ep.user_id
       WHERE ep.event_id = $1`,
      [req.params.id]
    );

    res.json({
      event: eventResult.rows[0],
      participants: participantsResult.rows,
    });
  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: 'Failed to fetch event',
    });
  }
});

router.put('/events/:id', requireAuth, async (req, res) => {
  const {
    title,
    duration_minutes,
    requested_window_start,
    requested_window_end,
    required_capacity,
    priority,
  } = req.body;

  if (
    !title ||
    !duration_minutes ||
    !requested_window_start ||
    !requested_window_end ||
    !required_capacity
  ) {
    return res.status(400).json({
      message: 'title, duration_minutes, requested_window_start, requested_window_end and required_capacity are required',
    });
  }

  if (duration_minutes <= 0 || required_capacity <= 0) {
    return res.status(400).json({
      message: 'duration_minutes and required_capacity must be positive',
    });
  }

  const newPriority =
    priority === undefined || priority === null || priority === ''
      ? null
      : Number(priority);

  if (newPriority !== null && ![1, 2, 3].includes(newPriority)) {
    return res.status(400).json({
      message: 'priority must be 1 (low), 2 (normal) or 3 (high)',
    });
  }

  const startDate = new Date(requested_window_start);
  const endDate = new Date(requested_window_end);

  if (startDate >= endDate) {
    return res.status(400).json({
      message: 'requested_window_start must be before requested_window_end',
    });
  }

  try {
    const existing = await pool.query(
      'SELECT id FROM events WHERE id = $1',
      [req.params.id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({
        message: 'Event not found',
      });
    }

    const result = await pool.query(
      `UPDATE events
       SET title = $1,
           duration_minutes = $2,
           requested_window_start = $3,
           requested_window_end = $4,
           required_capacity = $5,
           priority = COALESCE($7, priority),
           status = 'pending',
           scheduled_start = NULL,
           scheduled_end = NULL,
           room_id = NULL
       WHERE id = $6
       RETURNING *`,
      [
        title,
        duration_minutes,
        requested_window_start,
        requested_window_end,
        required_capacity,
        req.params.id,
        newPriority,
      ]
    );

    res.json({ event: result.rows[0] });
  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: 'Failed to update event',
    });
  }
});

router.delete('/events/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM events WHERE id = $1 RETURNING id',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Event not found',
      });
    }

    res.json({
      message: 'Event deleted',
      id: result.rows[0].id,
    });
  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: 'Failed to delete event',
    });
  }
});

module.exports = router;
