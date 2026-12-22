import { expect, test, vi } from "vitest";
import { createAuth, loginOptions } from "../worker/auth";
import app from "../worker/index";

app.post("/failure/:id", async (c) => {
  throw new Error(await c.req.text());
});

test("unexpected failures log only a fresh ID and fixed event", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const health = await app.request("/api/health");
    expect(health.status).toBe(200);
    expect(log).not.toHaveBeenCalled();

    const ids = new Set<string | null>();
    for (let i = 0; i < 2; i++) {
      const response = await app.request("/failure/private?token=secret", {
        method: "POST",
        headers: { authorization: "Bearer private", "x-request-id": "fake" },
        body: "private@example.test",
      });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "Request failed" });
      const requestId = response.headers.get("x-request-id");
      expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
      ids.add(requestId);
      expect(log.mock.calls).toStrictEqual([
        [{ event: "worker.request_failed", requestId }],
      ]);
      log.mockClear();
    }
    expect(ids.size).toBe(2);
  } finally {
    log.mockRestore();
  }
});

test("Better Auth drops messages and exception arguments", async () => {
  const origin = "https://starter.example";
  const env = {
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: crypto.randomUUID(),
    DB: {} as D1Database,
  };
  const auth = createAuth(env, loginOptions(env, origin, false));
  const { logger } = await auth.$context;
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    logger.error("Invalid callbackURL: /?token=secret", new Error("private"));
    expect(log.mock.calls).toStrictEqual([
      [
        {
          event: "auth.error",
          requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        },
      ],
    ]);
  } finally {
    log.mockRestore();
  }
});
