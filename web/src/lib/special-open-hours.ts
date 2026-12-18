// src/lib/special-open-hours.ts
// その日の営業時間。特別営業日に時間帯（例 10:00〜20:00）が入っていれば、曜日の営業時間ではなく、その時間帯で受ける。
// 特別営業日の「終了」は閉店（施術の終わり）として扱い、最終受付は曜日の営業時間と同じだけ前にする。
// 時間帯が2つ以上ある日（例 10:00〜12:00 と 14:00〜18:00）は、間を時間帯休業と同じように塞ぐ。

import { getBusinessHours } from "@/constants/salon";
import type { TimeRange } from "@/lib/availability";

export type BusinessHours = { open: string; close: string; lastBooking: string };

export type SpecialOpenRange = { startTime: string | null; endTime: string | null };

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

const toTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** 特別営業日の時間帯から、その日の営業時間と、時間帯の間（受けない時間）を決める。 */
export function resolveDayHours(
  date: Date,
  specialRanges: SpecialOpenRange[],
  defaults: BusinessHours = getBusinessHours(date)
): { businessHours: BusinessHours; gaps: TimeRange[] } {
  const ranges = specialRanges
    .filter((r): r is TimeRange => !!r.startTime && !!r.endTime && r.startTime < r.endTime)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  // 時間帯がない（終日営業）特別営業日、または特別営業日でない日は、曜日の営業時間。
  if (ranges.length === 0 || ranges.length !== specialRanges.length) {
    return { businessHours: { ...defaults }, gaps: [] };
  }

  const merged: TimeRange[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.startTime <= last.endTime) {
      if (range.endTime > last.endTime) last.endTime = range.endTime;
    } else {
      merged.push({ ...range });
    }
  }

  const open = merged[0].startTime;
  const close = merged[merged.length - 1].endTime;
  const margin = Math.max(0, toMinutes(defaults.close) - toMinutes(defaults.lastBooking));
  const lastBooking = toTime(Math.max(toMinutes(open), toMinutes(close) - margin));
  const gaps = merged.slice(1).map((range, i) => ({ startTime: merged[i].endTime, endTime: range.startTime }));
  return { businessHours: { open, close, lastBooking }, gaps };
}
