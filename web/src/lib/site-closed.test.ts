import { describe, expect, it } from "vitest";
import { decideClosedSite, siteClosed } from "./site-closed";

describe("closing MONË after the move to SOGA", () => {
  it("is off unless MONE_SITE_CLOSED is exactly 1", () => {
    expect(siteClosed({})).toBe(false);
    expect(siteClosed({ MONE_SITE_CLOSED: "true" })).toBe(false);
    expect(siteClosed({ MONE_SITE_CLOSED: "1" })).toBe(true);
  });

  it("skips scheduled jobs so customers are not mailed twice", () => {
    for (const path of ["/api/cron/send-reminders", "/api/cron/newsletter", "/api/cron/revalidate-notion"]) {
      expect(decideClosedSite("GET", path)).toBe("skip-cron");
    }
  });

  it("refuses every write except the admin's password sign-in and sign-out", () => {
    for (const [method, path] of [["POST", "/api/reservations"], ["PATCH", "/api/reservations/abc"], ["DELETE", "/api/reservations/abc"],
      ["POST", "/api/auth/register"], ["POST", "/api/auth/signin/resend"], ["POST", "/api/admin/reservations"], ["POST", "/api/sb-hub/webhook"],
      ["POST", "/admin/reservations"], ["POST", "/booking"]]) {
      expect(decideClosedSite(method, path), `${method} ${path}`).toBe("reject-write");
    }
    expect(decideClosedSite("POST", "/api/auth/callback/credentials")).toBe("pass");
    expect(decideClosedSite("POST", "/api/auth/signout")).toBe("pass");
  });

  it("shows the notice on public pages and keeps the admin screens and read APIs", () => {
    for (const path of ["/", "/booking", "/mypage", "/login", "/menu"]) expect(decideClosedSite("GET", path)).toBe("closed-page");
    for (const path of ["/admin", "/admin/reservations", "/api/admin/reservations", "/api/auth/session", "/api/availability"]) {
      expect(decideClosedSite("GET", path)).toBe("pass");
    }
  });
});
