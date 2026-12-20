export function getQrphTestUrl(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;

  if ("test_url" in response && typeof response.test_url === "string") {
    try {
      const url = new URL(response.test_url);
      const isPaymongo = url.hostname === "paymongo.com" || url.hostname.endsWith(".paymongo.com");
      if (url.protocol === "https:" && isPaymongo && !url.username && !url.password) {
        return url.href;
      }
    } catch {
      // Ignore invalid simulation URLs.
    }
  }

  for (const value of Object.values(response)) {
    const url = getQrphTestUrl(value);
    if (url) return url;
  }

  return null;
}
