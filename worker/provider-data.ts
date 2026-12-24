import { isNotNull, or } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { account, user } from "./db/schema";

// GitHub and Google only tell who is signing in, so their tokens and picture
// addresses are not kept. See docs/decisions/0007-provider-data.md.
export const noTokens = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};
export const noPicture = { image: null };

/** Clears what older versions of the Worker saved. */
export const clearProviderData = (db: DrizzleD1Database) => [
  db
    .update(account)
    .set(noTokens)
    .where(
      or(
        isNotNull(account.accessToken),
        isNotNull(account.refreshToken),
        isNotNull(account.idToken),
        isNotNull(account.accessTokenExpiresAt),
        isNotNull(account.refreshTokenExpiresAt),
      ),
    ),
  db.update(user).set(noPicture).where(isNotNull(user.image)),
];
