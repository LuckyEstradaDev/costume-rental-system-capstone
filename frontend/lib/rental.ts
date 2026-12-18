export const RENTAL_RETURN_WINDOW_DAYS = 5;
export const RENTAL_PICKUP_LEAD_DAYS = 14;
export const SAME_DAY_RESERVATION_REASON =
  "Same-day reservations are unavailable because staff need time to prepare the outfit. You can still pay in full.";

const shopDate = new Intl.DateTimeFormat("en-PH", {timeZone: "Asia/Manila", dateStyle: "short"});

export function isSameDayRental(eventDate: string, now = new Date()) {
  const date = new Date(eventDate);
  return Number.isFinite(date.getTime()) && shopDate.format(date) === shopDate.format(now);
}

export const addDays = (date: Date, days: number) => {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
};

export const getReturnDate = (eventDate: Date | string) =>
  addDays(new Date(eventDate), RENTAL_RETURN_WINDOW_DAYS);

export const getRecommendedPickupDate = (eventDate: Date | string) =>
  addDays(new Date(eventDate), -RENTAL_PICKUP_LEAD_DAYS);
