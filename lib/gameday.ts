/**
 * Game days run from GAME_DAY_ROLLOVER_HOUR (05:00) to 04:59 in
 * America/New_York. Game days are represented as "YYYY-MM-DD" strings.
 * All instants are stored in UTC.
 */
import { gameConfig, type GameConfig } from "@/config/game";

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

export function zonedParts(instant: Date, tz: string = gameConfig.GAME_DAY_TIMEZONE): ZonedParts {
  const parts = Object.fromEntries(formatter(tz).formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Offset of tz from UTC at an instant, in minutes (e.g. -300 for EST). */
function offsetMinutes(instant: Date, tz: string): number {
  const p = zonedParts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** Convert a wall-clock time in tz to a UTC instant. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  tz: string = gameConfig.GAME_DAY_TIMEZONE,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let offset = offsetMinutes(new Date(guess), tz);
  let result = guess - offset * 60000;
  // Re-evaluate once in case the guess straddled a DST change.
  const offset2 = offsetMinutes(new Date(result), tz);
  if (offset2 !== offset) {
    offset = offset2;
    result = guess - offset * 60000;
  }
  return new Date(result);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseGameDay(gameDay: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(gameDay);
  if (!m) throw new Error(`Invalid game day: ${gameDay}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function isGameDay(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

/** The game day an instant falls in. */
export function gameDayFor(instant: Date, config: GameConfig = gameConfig): string {
  const p = zonedParts(instant, config.GAME_DAY_TIMEZONE);
  let d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  if (p.hour < config.GAME_DAY_ROLLOVER_HOUR) d = new Date(d.getTime() - 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(gameDay: string, n: number): string {
  const { year, month, day } = parseGameDay(gameDay);
  const d = new Date(Date.UTC(year, month - 1, day + n));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** First instant of a game day (05:00 ET). */
export function gameDayStart(gameDay: string, config: GameConfig = gameConfig): Date {
  const { year, month, day } = parseGameDay(gameDay);
  return zonedTimeToUtc(year, month, day, config.GAME_DAY_ROLLOVER_HOUR, 0, config.GAME_DAY_TIMEZONE);
}

/** First instant after a game day ends (05:00 ET the next calendar day). */
export function gameDayEnd(gameDay: string, config: GameConfig = gameConfig): Date {
  return gameDayStart(addDays(gameDay, 1), config);
}

/**
 * Wall-clock time on a game day in ET. Hours below the rollover hour belong to
 * the following calendar date (e.g. 01:00 on game day 2026-01-01 is 01:00 on
 * 2026-01-02). Hours may exceed 23 (22:30 is 22.5; 24.5 is 00:30 next day).
 */
export function etTimeOnGameDay(gameDay: string, hour: number, minute = 0, config: GameConfig = gameConfig): Date {
  const { year, month, day } = parseGameDay(gameDay);
  let total = Math.round(hour * 60 + minute);
  let extraDays = 0;
  if (total < config.GAME_DAY_ROLLOVER_HOUR * 60) extraDays = 1;
  while (total >= 24 * 60) {
    total -= 24 * 60;
    extraDays += 1;
  }
  const d = new Date(Date.UTC(year, month - 1, day + extraDays));
  return zonedTimeToUtc(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    Math.floor(total / 60),
    total % 60,
    config.GAME_DAY_TIMEZONE,
  );
}

/** Hour of day in ET (with fraction), for comparing against windows. */
export function etHourOf(instant: Date, config: GameConfig = gameConfig): number {
  const p = zonedParts(instant, config.GAME_DAY_TIMEZONE);
  return p.hour + p.minute / 60;
}

/** ISO week key for a game day, e.g. "2026-W51". Weeks run Monday to Sunday. */
export function isoWeekKey(gameDay: string): string {
  const { year, month, day } = parseGameDay(gameDay);
  const d = new Date(Date.UTC(year, month - 1, day));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${pad(week)}`;
}

export function monthKey(gameDay: string): string {
  return gameDay.slice(0, 7);
}

/**
 * Seasons are calendar months of game days. Each season is a separate
 * competition: streaks and points start from zero on the 1st.
 */
export function seasonKey(gameDay: string): string {
  return monthKey(gameDay);
}

/** First game day of the season that contains this game day. */
export function seasonStartDay(gameDay: string): string {
  return `${seasonKey(gameDay)}-01`;
}
