const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const qty = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

const dateOnly = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export const formatMoney = (n: number) => currency.format(n);
export const formatQty = (n: number) => qty.format(n);
export const formatDateTime = (d: Date | string) =>
  dateTime.format(new Date(d));
export const formatDate = (d: Date | string) => dateOnly.format(new Date(d));

export function formatChange(n: number) {
  return `${n > 0 ? "+" : ""}${qty.format(n)}`;
}

export type StockLevel = "ok" | "low" | "out";

export function stockLevel(onHand: number, par: number): StockLevel {
  if (onHand <= 0) return "out";
  if (onHand <= par) return "low";
  return "ok";
}
