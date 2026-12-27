import { HOURS, ALL_ROOMS, DAYS } from '../js/constants.js';
import { formatIsoDate } from '../js/sheet-parser.js';
import { addr, bounds, coords, each } from './model.js';
import { weekDays } from './schedule.js';

// A month template has weekdays, not a single calendar date.
export function selectedBooking(book, locations, [x, y, , bottom]) {
  const pos =
    book.week && x && y
      ? { room: ALL_ROOMS[x - 1], hour: HOURS[Math.floor((y - 1) / 2)] }
      : book.monthId && locations?.get(addr(x, y));
  if (!pos?.room || !pos.hour) return;
  const dates = [];
  if (book.week) dates.push(formatIsoDate(weekDays(book.week)[book.index]));
  else {
    const [year, month] = book.monthId.split('-').map(Number);
    const date = new Date(year, month - 1, 1);
    while (date.getMonth() === month - 1) {
      if (DAYS[(date.getDay() + 6) % 7].id === pos.dayId) dates.push(formatIsoDate(date));
      date.setDate(date.getDate() + 1);
    }
  }
  const span = book.sheets[book.index].merges[addr(x, y)];
  const endRow = Math.max(bottom, y + (span?.[1] || 1) - 1);
  const endHour = book.week ? HOURS[Math.floor((endRow - 1) / 2)] : locations?.get(addr(x, endRow))?.hour;
  return { dates, room: pos.room, hour: pos.hour, endHour };
}

// Never put reservation text into the workbook. Only an indicator and a
// tooltip are painted on the weekly grid, including both half-hour rows.
export function showBookings(book, ws, data) {
  if (!book.week || !ws) return;
  const sheet = book.sheets[book.index];
  for (const td of ws.table.querySelectorAll('[data-booking]')) {
    delete td.dataset.booking;
    delete td.dataset.bookingLabel;
    td.style.removeProperty('--booking-color');
    const note = sheet.cells[addr(+td.dataset.x, +td.dataset.y)]?.note;
    if (note) td.title = note;
    else td.removeAttribute('title');
  }
  if (data?.date !== formatIsoDate(weekDays(book.week)[book.index])) return;
  const merged = new Map();
  for (const [key, span] of Object.entries(sheet.merges)) {
    const [x, y] = coords(key);
    each(bounds(key, span), (k) => merged.set(k, ws.records[y][x].element));
  }
  for (const entry of data.markers) {
    const x = ALL_ROOMS.indexOf(entry.room) + 1,
      y = HOURS.indexOf(entry.hour) * 2 + 1;
    if (x < 1 || y < 1) continue;
    const label = [entry.hour, entry.room, entry.title, entry.status].filter(Boolean).join(' · ');
    const targets = new Set([y, y + 1].map((i) => merged.get(addr(x, i)) || ws.records[i][x].element));
    for (const td of targets) {
      td.dataset.booking = entry.status;
      td.dataset.bookingLabel ||= [entry.title, entry.status].filter(Boolean).join(' · ');
      td.title = [td.title, label].filter(Boolean).join('\n');
      if (/^#[\da-f]{6}$/i.test(entry.color)) td.style.setProperty('--booking-color', entry.color);
    }
  }
}
