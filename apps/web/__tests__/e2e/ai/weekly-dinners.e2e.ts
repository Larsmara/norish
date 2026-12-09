/**
 * Downstream: the weekly dinners on the dashboard, from switching the preference to undoing a cook.
 */
import { clearDevicePreferences } from "../harness/device-preferences";
import { seedRecipe } from "./cookbooks-support";
import { expect, test } from "./fixture";

test.beforeEach(async () => {
  await clearDevicePreferences();
});

test("weekly dinners: switch the preference, add a recipe, mark it cooked and undo", async ({
  page,
}) => {
  const name = `Weekly Stew ${Date.now()}`;

  await seedRecipe(name);

  // Daily is the default: today's meals, no weekly section.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "This week's dinners" })).toHaveCount(0);

  await page.goto("/settings/account");
  await page.getByRole("button", { name: /Dinner section/ }).click();
  await page.getByRole("option", { name: "Weekly dinners", exact: true }).click();
  await expect(page.getByRole("option", { name: "Weekly dinners", exact: true })).toHaveAttribute(
    "aria-selected",
    "true"
  );

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "This week's dinners" })).toBeVisible();
  await expect(page.getByText("No dinners planned this week")).toBeVisible();

  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByRole("button", { name }).click();

  const card = page.locator("[data-cooked]").filter({ hasText: name });

  await expect(card).toHaveAttribute("data-cooked", "false");

  await expect(card.getByText("2 servings")).toBeVisible();
  await card.getByRole("button", { name: "More servings" }).click();
  await expect(card.getByText("3 servings")).toBeVisible();
  await page.reload();
  await expect(card.getByText("3 servings")).toBeVisible();

  await card.getByRole("button", { name: "Mark as cooked" }).click();
  await expect(card).toHaveAttribute("data-cooked", "true");
  await expect(card.getByLabel("Cooked")).toBeVisible();

  await card.getByRole("button", { name: "Undo cooked" }).click();
  await expect(card).toHaveAttribute("data-cooked", "false");
  await expect(card.getByRole("button", { name: "Mark as cooked" })).toBeVisible();

  // Switching back restores today's meals.
  await page.goto("/settings/account");
  await page.getByRole("button", { name: /Dinner section/ }).click();
  await page.getByRole("option", { name: "Today's meals", exact: true }).click();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "This week's dinners" })).toHaveCount(0);
});
