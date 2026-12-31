import type { Performed } from "../shared/training";

/** Accepts the comma that Finnish keyboards have. Null if it is not a number. */
function parseNumber(text: string) {
  const value = text.trim().replace(",", ".");
  return /^\d+(\.\d*)?$|^\.\d+$/.test(value) ? Number(value) : null;
}

const scaled = (text: string, by: number) => {
  // Left empty for body weight, or without a distance.
  if (!text.trim()) return 0;
  const value = parseNumber(text);
  return value === null ? null : Math.round(value * by);
};
export const parseKilos = (text: string) => scaled(text, 1000);
export const parseKilometers = (text: string) => scaled(text, 1000);
export const parseReps = (text: string) =>
  /^\d+$/.test(text.trim()) ? Number(text) : null;

/** Minutes, such as 25 or 25,5, or a time such as 25:30 or 1:05:00. */
export function parseSeconds(text: string) {
  const parts = text.trim().split(":");
  if (parts.length === 1) {
    const minutes = parseNumber(text);
    return minutes === null ? null : Math.round(minutes * 60);
  }
  if (
    parts.length > 3 ||
    !/^\d+$/.test(parts[0]) ||
    !parts.slice(1).every((part) => /^[0-5]\d$/.test(part))
  )
    return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

export function secondsText(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes}:${String(rest).padStart(2, "0")}` : String(minutes);
}

export const numberText = (value: number, locale: string) =>
  value.toLocaleString(locale, {
    maximumFractionDigits: 3,
    useGrouping: false,
  });

/** One line for what was done, such as "60 kg × 8, 8, 6 · 50 kg × 10". */
export function setsText(
  performed: Performed,
  locale: string,
  words: { reps: string },
) {
  if (performed.kind === "endurance")
    return performed.sets
      .map(
        ({ seconds, meters }) =>
          secondsText(seconds) +
          " min" +
          (meters ? `, ${numberText(meters / 1000, locale)} km` : ""),
      )
      .join(" · ");
  const groups: { grams: number; reps: number[] }[] = [];
  for (const { grams, reps } of performed.sets) {
    const last = groups.at(-1);
    if (last?.grams === grams) last.reps.push(reps);
    else groups.push({ grams, reps: [reps] });
  }
  return groups
    .map(({ grams, reps }) =>
      grams
        ? `${numberText(grams / 1000, locale)} kg × ${reps.join(", ")}`
        : `${reps.join(", ")} ${words.reps}`,
    )
    .join(" · ");
}

export function clock(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
