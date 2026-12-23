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
