import {HTTPError} from "./HttpError.js";

// Provider-only charge; transaction totals retain their original amounts.
export const PAYMONGO_CHARGE_CENTS = 100;

export function getPaymongoLiveSecret() {
  const secret = process.env.PAYMONGO_SECRET_KEY;
  if (!secret?.startsWith("sk_live_")) {
    throw new HTTPError("PayMongo live secret key is not configured.", 503);
  }
  return secret;
}
