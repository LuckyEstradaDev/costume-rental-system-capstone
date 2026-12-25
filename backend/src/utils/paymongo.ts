import {HTTPError} from "./HttpError.js";

// Provider-only charge; transaction totals retain their original amounts.
export const PAYMONGO_CHARGE_CENTS = 100;

export function isPaymongoDemoSimulationEnabled() {
  return process.env.PAYMONGO_DEMO_SIMULATION_ENABLED === "true" &&
    Boolean(process.env.PAYMONGO_TEST_SECRET_KEY?.startsWith("sk_test_"));
}

export function getPaymongoTestSecret() {
  const secret = process.env.PAYMONGO_TEST_SECRET_KEY;
  if (!secret?.startsWith("sk_test_")) {
    throw new HTTPError("PayMongo test secret key is not configured.", 503);
  }
  return secret;
}
