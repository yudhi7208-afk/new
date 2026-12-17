// Fixed WIB boundaries. Draw the campaign once, not per request, Worker or tab.
// Each day's draw used node:crypto.randomInt(1, 6), redrawing adjacent repeats.
// Keep the schedule server-side; only the current quote reveals its discount.
export const promoStart = Date.parse('2026-12-18T00:00:00+07:00');
export const promoEnd = Date.parse('2027-01-01T00:00:00+07:00');
const rates = [1, 4, 1, 4, 3, 2, 4, 2, 4, 2, 5, 3, 1, 3];

export function campaignActive(at = Date.now()) {
  return at >= promoStart && at < promoEnd;
}

export function dailyPrice(originalAmount, at = Date.now()) {
  const day = Math.floor((at - promoStart) / 86400000);
  const discountPercent = originalAmount > 0 && campaignActive(at) ? rates[day] : 0;
  const discountAmount = Math.round(originalAmount * discountPercent / 100);
  return { originalAmount, discountPercent, discountAmount, baseAmount: originalAmount - discountAmount };
}
