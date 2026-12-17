const MONEY_FORMAT = new Intl.NumberFormat("en-AU", {
  maximumFractionDigits: 0,
});

/** Price as "$412,300". */
export function formatMoney(value: number): string {
  return `$${MONEY_FORMAT.format(value)}`;
}

/** The app's short price style: "$430k", "$119.9k", "$1.25m". */
export function formatMoneyShort(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `$${Number((value / 1_000_000).toFixed(3))}m`;
  return `$${Number((value / 1_000).toFixed(1))}k`;
}

/**
 * Price change as "+$12,300" or "−$12,300" (true minus sign).
 * Zero and null show as "-".
 */
export function formatChange(value: number | null): string {
  if (value === null || value === 0) {
    return "-";
  }

  const sign = value > 0 ? "+" : "−";

  return `${sign}${formatMoney(Math.abs(value))}`;
}

/**
 * A safety net for narrow table cells: from $1,000,000 (seven digits) a
 * price shows as "$1.2M" or "$241.5M", so a runaway value can't overflow
 * into the next column. Below that, the same as formatMoney.
 */
export function formatMoneyCompact(value: number): string {
  if (Math.abs(value) < 1_000_000) return formatMoney(value);
  return `$${(value / 1_000_000).toFixed(1)}M`;
}

/** formatChange with formatMoneyCompact: "+$241.5M"; zero and null "-". */
export function formatChangeCompact(value: number | null): string {
  if (value === null || value === 0) {
    return "-";
  }
  return `${value > 0 ? "+" : "−"}${formatMoneyCompact(Math.abs(value))}`;
}
