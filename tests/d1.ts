import { readdirSync, readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

/** Starts an empty local D1 database with every migration applied. */
export async function migratedD1() {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch: () => new Response() }",
      d1Databases: ["DB"],
    }),
  );
  const DB = await mf.getD1Database("DB");
  for (const name of readdirSync("migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    for (const sql of readFileSync("migrations/" + name, "utf8").split(
      "--> statement-breakpoint",
    ))
      if (sql.trim()) await DB.prepare(sql.trim()).run();
  return { DB, dispose: () => mf.dispose() };
}
