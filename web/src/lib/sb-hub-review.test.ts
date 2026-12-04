// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SbHubBookingStateAnswer } from "@/lib/sb-hub";

const findMany = vi.fn();
const updateMany = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: { reservation: { findMany: (...a: unknown[]) => findMany(...a), updateMany: (...a: unknown[]) => updateMany(...a) } },
}));
vi.mock("@/lib/email", () => ({ sendReservationConfirmationEmail: vi.fn() }));

const { recheckUnsettledSbBookings } = await import("./sb-hub-review");

const now = new Date("2026-12-04T03:00:00Z"); // JST 12/04 12:00
const answers = new Map<string, SbHubBookingStateAnswer>();
const getState = vi.fn(async (id: string) => answers.get(id) ?? { kind: "UNREACHABLE" as const });

beforeEach(() => {
  findMany.mockReset();
  updateMany.mockReset().mockResolvedValue({ count: 1 });
  getState.mockClear();
  answers.clear();
});

describe("recheckUnsettledSbBookings", () => {
  it("asks SOGA only about upcoming bookings marked applied here without an SB number", async () => {
    findMany.mockResolvedValue([]);
    await recheckUnsettledSbBookings({ now, getState });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        date: { gte: new Date("2026-12-04T00:00:00Z") },
        status: "CONFIRMED",
        sbState: "APPLIED",
        sbVersion: { gt: 0 },
        sbReservationNo: null,
      },
      take: 10,
    }));
    expect(getState).not.toHaveBeenCalled();
  });

  it("puts a booking SOGA still cannot settle back on the owner's list", async () => {
    // 2026-11-21：SOGAに伝えずにMONËの中だけで「SBに入っていた」にされ、SOGAでは確認が必要のまま残った申込。
    findMany.mockResolvedValue([{ id: "res_local", sbVersion: 1 }]);
    answers.set("res_local", { kind: "FOUND", version: 1, state: "VERIFY_REQUIRED", sbReservationNo: null });
    await recheckUnsettledSbBookings({ now, getState });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "res_local", status: "CONFIRMED", sbState: "APPLIED", sbVersion: 1 },
      data: { sbState: "VERIFY_REQUIRED", sbNeedsReview: true },
    });
  });

  it("keeps SOGA's number when SOGA agrees it is applied, so it is not asked again", async () => {
    findMany.mockResolvedValue([{ id: "res_ok", sbVersion: 2 }]);
    answers.set("res_ok", { kind: "FOUND", version: 2, state: "APPLIED", sbReservationNo: "YH71841322" });
    await recheckUnsettledSbBookings({ now, getState });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "res_ok", status: "CONFIRMED", sbState: "APPLIED", sbVersion: 2, sbReservationNo: null },
      data: { sbReservationNo: "YH71841322" },
    });
  });

  it("changes nothing for another version, an unknown booking, no answer, or applied without a number", async () => {
    findMany.mockResolvedValue([
      { id: "res_old", sbVersion: 2 }, { id: "res_unknown", sbVersion: 1 }, { id: "res_down", sbVersion: 1 }, { id: "res_nono", sbVersion: 1 },
    ]);
    answers.set("res_old", { kind: "FOUND", version: 1, state: "VERIFY_REQUIRED", sbReservationNo: null });
    answers.set("res_unknown", { kind: "UNKNOWN_BOOKING" });
    answers.set("res_nono", { kind: "FOUND", version: 1, state: "APPLIED", sbReservationNo: null });
    await recheckUnsettledSbBookings({ now, getState });
    expect(getState).toHaveBeenCalledTimes(4);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
