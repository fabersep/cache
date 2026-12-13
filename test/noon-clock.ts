/**
 * Tests place activity relative to the real clock ("ten minutes ago", "an hour after the start of
 * today") and then read it back as today's. Run shortly after local midnight, such times fall on the
 * day before or after now, and day-based tests fail. To keep them independent of when they run, the
 * test process (and every CLI it starts, which inherits `process.env`) uses a fixed-offset time zone
 * in which the local time is about noon. Node applies a `TZ` set at run time.
 */
const utcHour = new Date().getUTCHours();
const offset = 12 - utcHour; // -11 .. +12, all valid `Etc/GMT` zones
process.env.TZ = offset === 0 ? 'UTC' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;

export {};
