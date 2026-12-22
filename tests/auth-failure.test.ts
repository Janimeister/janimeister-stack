import { readdirSync, readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { expect, test, vi } from "vitest";
import app from "../worker/index";

test("a database failure inside Better Auth logs no query parameters", async () => {
  const origin = "https://starter.example";
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch: () => new Response() }",
      d1Databases: ["DB"],
    }),
  );
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const DB = await mf.getD1Database("DB");
    for (const name of readdirSync("migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort())
      for (const sql of readFileSync("migrations/" + name, "utf8").split(
        "--> statement-breakpoint",
      ))
        if (sql.trim()) await DB.prepare(sql.trim()).run();
    const signIn = () =>
      app.request(
        origin + "/api/auth/sign-in/email",
        {
          method: "POST",
          headers: {
            origin,
            "content-type": "application/json",
            "cf-connecting-ip": "192.0.2.1",
          },
          body: JSON.stringify({
            email: "private@example.test",
            password: "private-password",
          }),
        },
        {
          DB,
          BETTER_AUTH_URL: origin,
          BETTER_AUTH_SECRET: crypto.randomUUID(),
          EMAIL_FROM: "account@example.test",
          RESEND_API_KEY: "test-only",
        },
        { waitUntil() {}, passThroughOnException() {}, props: {} },
      );

    expect((await signIn()).status).toBe(401);
    expect(log).not.toHaveBeenCalled();

    // Rate limiting still works, so the failure happens inside the auth route.
    await DB.prepare("ALTER TABLE user RENAME TO missing").run();
    const response = await signIn();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Request failed" });
    expect(log.mock.calls).toStrictEqual([
      [
        {
          event: "worker.request_failed",
          requestId: response.headers.get("x-request-id"),
        },
      ],
    ]);
  } finally {
    log.mockRestore();
    await mf.dispose();
  }
});
