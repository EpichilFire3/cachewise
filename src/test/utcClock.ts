// The clock text the status line and receipt lines show is in the local time zone (formatClockSeconds and
// formatHourMinute). The files that assert that text import this module first, before any application
// module, so the local time zone is UTC and every HH:MM and HH:MM:SS literal is read straight off the ISO
// instant it is built from (ledger Ruling S1).

process.env['TZ'] = 'UTC';

export {};
