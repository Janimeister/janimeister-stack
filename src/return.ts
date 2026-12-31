const pages = [
  "/insights",
  "/settings/profile",
  "/settings/sessions",
  "/settings/training",
  "/settings/account",
  "/settings/security",
  "/admin",
] as const;
const key = "return-to";

/** Remembers which page a signed-out visitor asked for, in this tab only. */
export function rememberPage(path: string) {
  // Other pages keep the earlier choice, because sign-in passes through several.
  if (!pages.some((page) => page === path)) return;
  try {
    sessionStorage.setItem(key, path);
  } catch {
    // Full session storage can still hold an older destination.
    forgetPage();
  }
}

/** The page to open after sign-in. Only the fixed paths above are possible. */
export function returnPage() {
  try {
    const saved = sessionStorage.getItem(key);
    return pages.find((page) => page === saved) ?? "/dashboard";
  } catch {
    return "/dashboard";
  }
}

export function forgetPage() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Browser policy can also block removal.
  }
}
