import { describe, expect, it } from "vitest";
import { loginOptions } from "../worker/auth";
import { profile } from "../shared/contracts";

const origin = "https://app.example";
const env = { BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: "a".repeat(32) };
describe("provider configuration", () => {
  it("only exposes fully configured providers", () => {
    expect(
      loginOptions(
        {
          ...env,
          GITHUB_CLIENT_ID: "id",
          GOOGLE_CLIENT_ID: "id",
          GOOGLE_CLIENT_SECRET: "key",
        },
        origin,
        false,
      ),
    ).toEqual({ github: false, google: true, local: false, email: false });
  });
  it("restricts unverified sign-in to the local development server", () => {
    const loopback = "http://localhost:5173";
    const local = { ...env, BETTER_AUTH_URL: loopback };
    expect(loginOptions(local, loopback, true).local).toBe(true);
    expect(() => loginOptions(local, loopback, false)).toThrow();
    expect(loginOptions(env, origin, true).local).toBe(false);
  });
  it("rejects a mismatched origin or missing secret", () => {
    expect(() => loginOptions(env, "https://other.example", false)).toThrow();
    expect(() =>
      loginOptions({ ...env, BETTER_AUTH_SECRET: "" }, origin, false),
    ).toThrow();
  });
});
it("validates display names without accepting extra fields", () => {
  expect(profile.parse({ name: " Jani " })).toEqual({ name: "Jani" });
  for (const input of [
    { name: " " },
    { name: "a".repeat(65) },
    { name: "test", role: "admin" },
  ]) {
    expect(profile.safeParse(input).success).toBe(false);
  }
});

it("rejects incomplete Turnstile configuration", () => {
  for (const option of [
    { TURNSTILE_SECRET_KEY: "key" },
    { TURNSTILE_SITE_KEY: "site" },
  ]) {
    expect(() => loginOptions({ ...env, ...option }, origin, false)).toThrow();
  }
});
