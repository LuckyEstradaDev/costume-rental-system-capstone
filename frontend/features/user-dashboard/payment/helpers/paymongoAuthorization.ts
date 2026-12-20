export function getPaymongoAuthorization(mode: unknown) {
  if (mode !== "live") {
    throw new Error("PayMongo live mode is required.");
  }

  const publicKey = process.env.NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY;
  if (!publicKey?.startsWith("pk_live_")) {
    throw new Error("PayMongo live public key is not configured.");
  }

  return "Basic " + btoa(publicKey + ":");
}
