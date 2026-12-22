import { or, sql, type AnyColumn } from "drizzle-orm";

/**
 * Finds text in any of the columns, ignoring case. D1 limits LIKE patterns to
 * 50 bytes, which is shorter than many email addresses, so this uses instr.
 */
export function contains(columns: AnyColumn[], search: string) {
  const text = search.normalize("NFC").toLowerCase();
  // SQLite's lower() only changes A to Z, so fold the other letters searched for.
  // The cap keeps the query well below D1's limit of 100 parameters.
  const letters = [...new Set(text)]
    .filter((c) => c > "\x7f" && c.toUpperCase() !== c)
    .slice(0, 12);
  return or(
    ...columns.map((column) => {
      const folded = letters.reduce(
        (value, c) => sql`replace(${value}, ${c.toUpperCase()}, ${c})`,
        sql`lower(${column})`,
      );
      return sql`instr(${folded}, ${text}) > 0`;
    }),
  );
}
