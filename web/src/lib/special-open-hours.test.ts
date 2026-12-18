import { describe, expect, it } from "vitest";
import { resolveDayHours } from "@/lib/special-open-hours";

const weekday = { open: "10:00", lastBooking: "20:00", close: "21:00" };
const day = new Date("2026-12-28T03:00:00Z");

describe("resolveDayHours", () => {
  it("特別営業日でない日は曜日の営業時間", () => {
    expect(resolveDayHours(day, [], weekday)).toEqual({ businessHours: weekday, gaps: [] });
  });

  it("時間帯のない特別営業日（終日営業）は曜日の営業時間", () => {
    expect(resolveDayHours(day, [{ startTime: null, endTime: null }], weekday).businessHours).toEqual(weekday);
  });

  it("時間帯があれば、その時間帯で開店・閉店し、最終受付は曜日と同じだけ前", () => {
    expect(resolveDayHours(day, [{ startTime: "10:00", endTime: "20:00" }], weekday))
      .toEqual({ businessHours: { open: "10:00", close: "20:00", lastBooking: "19:00" }, gaps: [] });
  });

  it("時間帯が2つなら、間を受けない", () => {
    expect(resolveDayHours(day, [{ startTime: "14:00", endTime: "18:00" }, { startTime: "10:00", endTime: "12:00" }], weekday))
      .toEqual({ businessHours: { open: "10:00", close: "18:00", lastBooking: "17:00" }, gaps: [{ startTime: "12:00", endTime: "14:00" }] });
  });

  it("重なる時間帯はつなげる・最終受付は開店より前にしない", () => {
    expect(resolveDayHours(day, [{ startTime: "10:00", endTime: "10:30" }, { startTime: "10:15", endTime: "10:40" }], weekday))
      .toEqual({ businessHours: { open: "10:00", close: "10:40", lastBooking: "10:00" }, gaps: [] });
  });
});
