import { describe, expect, it } from "vitest";

import { isTapWater } from "@norish/shared/lib/tap-water";

describe("isTapWater", () => {
  it.each([
    "Vann",
    "vann, varmt",
    "Vann (kaldt)",
    "kaldt vann",
    "kokende vann",
    "springvann",
    "water",
    "cold tap water",
    "Water, boiling",
  ])("leaves %s off a week's shopping", (name) => {
    expect(isTapWater(name)).toBe(true);
  });

  it.each([
    "kokosvann",
    "Vann (med kullsyre)",
    "water (sparkling)",
    "coconut water",
    "sparkling water",
    "vann med kullsyre",
    "rosenvann",
    "water chestnuts",
    "vannmelon",
    "warm",
    "water, rose water",
  ])("keeps %s, which is bought", (name) => {
    expect(isTapWater(name)).toBe(false);
  });
});
