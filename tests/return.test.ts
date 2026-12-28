import { expect, test, vi } from "vitest";
import { rememberPage, returnPage } from "../src/return";

test("a full store does not send sign-in to an older page", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (values.size) throw new DOMException("Full", "QuotaExceededError");
      values.set(key, value);
    },
    removeItem: (key: string) => values.delete(key),
  });

  try {
    rememberPage("/admin");
    rememberPage("/login");
    expect(returnPage()).toBe("/admin");

    rememberPage("/settings/security");
    expect(returnPage()).toBe("/dashboard");
  } finally {
    vi.unstubAllGlobals();
  }
});
