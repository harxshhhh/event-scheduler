
ALTER TABLE events
ADD COLUMN recurrence_frequency VARCHAR(10),
ADD COLUMN recurrence_count SMALLINT,
ADD COLUMN recurrence_series_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
ADD COLUMN occurrence_number SMALLINT;

ALTER TABLE events
ADD CONSTRAINT events_recurrence_frequency_check
CHECK (
    recurrence_frequency IS NULL
    OR recurrence_frequency IN ('daily', 'weekly')
);

ALTER TABLE events
ADD CONSTRAINT events_recurrence_count_check
CHECK (
    recurrence_count IS NULL
    OR recurrence_count BETWEEN 1 AND 10
);
