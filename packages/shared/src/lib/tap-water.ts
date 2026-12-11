const WATER: ReadonlySet<string> = new Set(["vann", "springvann", "water", "tapwater"]);

/** What may be said of water out of the tap without making it something to buy. */
const FROM_THE_TAP: ReadonlySet<string> = new Set([
  "tap",
  "cold",
  "warm",
  "hot",
  "boiling",
  "boiled",
  "lukewarm",
  "kaldt",
  "iskaldt",
  "varmt",
  "lunkent",
  "hett",
  "kokende",
  "kokt",
]);

/**
 * Whether a recipe line's name is ordinary tap water ("vann, varmt", "cold water"), which a week's
 * shopping leaves out. Every word, in brackets too, has to be water or its temperature, so water
 * that is bought ("coconut water", "kokosvann", "water (sparkling)") is not.
 */
export function isTapWater(name: string): boolean {
  const words = name
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);

  return (
    words.filter((word) => WATER.has(word)).length === 1 &&
    words.every((word) => WATER.has(word) || FROM_THE_TAP.has(word))
  );
}
