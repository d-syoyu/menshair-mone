// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.fn();
const create = vi.fn();
const update = vi.fn();
const updateMany = vi.fn();
const upsert = vi.fn();
const withinRateLimit = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => findUnique(...args),
      create: (...args: unknown[]) => create(...args),
      update: (...args: unknown[]) => update(...args),
      updateMany: (...args: unknown[]) => updateMany(...args),
      upsert: (...args: unknown[]) => upsert(...args),
    },
  },
}));

vi.mock("@/lib/login-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/login-guard")>()),
  withinRateLimit: (...args: unknown[]) => withinRateLimit(...args),
}));

const { POST } = await import("./route");

const VALID = { name: "山田 太郎", phone: "090-1234-5678", email: "taro@example.com" };

const ORIGIN = "https://mone.example.com";

function register(body: unknown, headers: Record<string, string> = { origin: ORIGIN }) {
  return POST(new Request(`${ORIGIN}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
    body: JSON.stringify(body),
  }));
}

describe("POST /api/auth/register", () => {
  beforeEach(() => {
    findUnique.mockReset();
    create.mockReset();
    update.mockReset();
    updateMany.mockReset();
    upsert.mockReset();
    withinRateLimit.mockReset().mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("creates a customer for a new email", async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: "u1" });

    const response = await register(VALID);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(create).toHaveBeenCalledWith({
      data: { email: VALID.email, name: VALID.name, phone: VALID.phone, role: "CUSTOMER" },
    });
  });

  it("does not change an existing user's name or phone", async () => {
    findUnique.mockResolvedValue({ id: "victim" });

    const response = await register({ ...VALID, name: "別人", phone: "080-0000-0000" });

    expect(response.status).toBe(200);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("answers the same for a new and an existing email", async () => {
    findUnique.mockResolvedValueOnce(null);
    create.mockResolvedValueOnce({ id: "u1" });
    const fresh = await register(VALID);

    findUnique.mockResolvedValueOnce({ id: "u1" });
    const existing = await register(VALID);

    expect(existing.status).toBe(fresh.status);
    expect(await existing.json()).toEqual(await fresh.json());
  });

  it("treats a concurrent duplicate registration like an existing email", async () => {
    findUnique.mockResolvedValue(null);
    create.mockRejectedValue(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));

    const response = await register(VALID);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(update).not.toHaveBeenCalled();
  });

  it("still fails on other database errors", async () => {
    findUnique.mockResolvedValue(null);
    create.mockRejectedValue(new Error("connection lost"));

    const response = await register(VALID);

    expect(response.status).toBe(500);
  });

  it("rejects missing fields before touching the database", async () => {
    const response = await register({ email: VALID.email, name: VALID.name });

    expect(response.status).toBe(400);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("refuses a request that did not come from this site", async () => {
    const response = await register(VALID, { origin: "https://evil.example.net" });

    expect(response.status).toBe(403);
    expect(findUnique).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("answers success but creates nothing when the hidden field is filled", async () => {
    const response = await register({ ...VALID, website: "https://spam.example" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(findUnique).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(withinRateLimit).not.toHaveBeenCalled();
  });

  it("limits sign-ups to 5 an hour from one IP", async () => {
    withinRateLimit.mockResolvedValue(false);

    const response = await register(VALID);

    expect(response.status).toBe(429);
    expect(withinRateLimit).toHaveBeenCalledWith("register:ip", "203.0.113.7", 5, 3600);
    expect(create).not.toHaveBeenCalled();
  });
});
