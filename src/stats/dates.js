// All dates are local time, formatted by hand so every system gives the same text.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOUR_MS = 60 * 60 * 1000;

/** A day runs from 4am to 4am, so a late night belongs to the day it started. */
export const DAY_STARTS_AT = 4;

const pad = (n) => String(n).padStart(2, '0');

export function dayKey(time) {
  const date = new Date(time - DAY_STARTS_AT * HOUR_MS);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const dayNumber = (key) => Date.parse(`${key}T00:00:00Z`) / (24 * HOUR_MS);

export function longestStreak(keys) {
  const days = [...new Set(keys)].map(dayNumber).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < days.length; i += 1) {
    run = i > 0 && days[i] - days[i - 1] === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

/** The Monday of a day's week, as a day number, to group commits by week. */
export function weekKey(time) {
  const day = dayNumber(dayKey(time));
  // Day 0 (1 January 1970) was a Thursday.
  return day - ((day + 3) % 7);
}

export const shortDate = (time) => `${MONTHS[new Date(time).getMonth()]} ${new Date(time).getDate()}`;

export const monthName = (index) => MONTHS[index];

export function clockTime(time) {
  const date = new Date(time);
  const hour = date.getHours();
  return `${hour % 12 || 12}:${pad(date.getMinutes())}${hour < 12 ? 'am' : 'pm'}`;
}

export const hourLabel = (hour) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
