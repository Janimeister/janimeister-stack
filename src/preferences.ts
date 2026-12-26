type Preference = "language" | "theme";

export function readPreference(key: Preference) {
  try {
    return localStorage.getItem(key);
  } catch {
    // Browser policy can block even the localStorage getter.
    return null;
  }
}

export function savePreference(key: Preference, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

const languages = ["en", "fi"] as const;

/** The saved choice, or else the first language of the browser that the app has. */
export function chooseLanguage(
  saved: string | null,
  wanted: readonly string[],
) {
  // Browsers can add a region, such as "fi-FI".
  for (const tag of [saved ?? "", ...wanted]) {
    const found = languages.find((l) => l === tag.toLowerCase().split("-")[0]);
    if (found) return found;
  }
  return "en";
}
