import type { Performed, Unit } from "../shared/training";
import { locale, t } from "./i18n";
import { numberText, setsText } from "./units";

type Key = Parameters<typeof t>[0];

/** Puts values into a text of the dictionary. */
export const fill = (key: Key, values: Record<string, string | number>) =>
  t(key).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));

// The date has no time zone, so read and show it as UTC.
export const dateText = (
  date: string,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  },
) => new Date(date).toLocaleDateString(locale, { ...options, timeZone: "UTC" });

/** 0 is Monday. */
export const weekdayText = (day: number) =>
  // A Monday.
  dateText(`2024-01-0${day + 1}`, { weekday: "long" });

export const sets = (performed: Performed) =>
  setsText(performed, locale, { reps: t("reps") });

export const valueText = (value: number, unit: Unit) =>
  `${numberText(value, locale)} ${unit === "reps" ? t("reps") : unit}`;
