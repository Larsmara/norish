/**
 * An amount as a decimal, as every surface shows it: up to three decimals, no trailing zeros,
 * the locale's decimal mark, and never 0 for an amount that is not. Display only.
 *
 * Imports nothing, so both the amount and the unit formatters can use it.
 */
export function formatDecimal(num: number, locale = "en"): string {
  const tiny = num !== 0 && Math.abs(num) < 0.0005;

  return new Intl.NumberFormat(locale, {
    ...(tiny ? { maximumSignificantDigits: 1 } : { maximumFractionDigits: 3 }),
    numberingSystem: "latn",
    useGrouping: false,
  }).format(num);
}
