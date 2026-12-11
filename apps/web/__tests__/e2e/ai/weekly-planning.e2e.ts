import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";

import { clearDevicePreferences, setDevicePreferences } from "../harness/device-preferences";
import { readRecipe, waitForRecipe } from "../harness/recipes";
import { callTrpc } from "../harness/trpc";
import { seedRecipe } from "./cookbooks-support";
import { expect, test } from "./fixture";
import { readOwnerGrocery } from "./grocery-prices-support";

/** What the grocery list's headings say is left to buy, added up. */
async function headingCount(page: Page) {
  const headings = await page.getByTestId("store-meta").allTextContents();

  return headings.reduce((sum, text) => sum + Number(/\d+/.exec(text)?.[0] ?? 0), 0);
}

test("weekly planning: choose dinners and save-only recipes, then accept", async ({
  aiStack,
  page,
}) => {
  const dinner = `Proposal dinner ${Date.now()}`;
  const saved = `Proposal saved ${Date.now()}`;

  await clearDevicePreferences();
  const dinnerId = await seedRecipe(dinner, ["flour", "salt"]);
  await seedRecipe(saved);
  await page.goto("/weekly-planning");
  await expect(page.getByRole("heading", { name: "Weekly planning" })).toBeVisible();
  await page.getByRole("button", { name: "Add recipe", exact: true }).click();
  await page.getByRole("button", { name: dinner, exact: true }).click();
  const dinnerCard = page.getByTestId("proposal-card").filter({ hasText: dinner });

  await expect(dinnerCard.getByText("2 servings")).toBeVisible();
  await dinnerCard.getByText("Dinner", { exact: true }).click();
  await expect(dinnerCard.getByRole("checkbox", { name: "Dinner", exact: true })).toBeChecked();
  await dinnerCard.getByRole("button", { name: "More servings" }).click();
  await expect(dinnerCard.getByText("3 servings")).toBeVisible();

  await page.getByRole("button", { name: "Add recipe", exact: true }).click();
  await page.getByRole("button", { name: saved, exact: true }).click();
  const savedCard = page.getByTestId("proposal-card").filter({ hasText: saved });

  await savedCard.getByText("Save recipe", { exact: true }).click();
  await expect(savedCard.getByRole("checkbox", { name: "Save recipe", exact: true })).toBeChecked();
  await page.reload();
  await expect(dinnerCard.getByText("3 servings")).toBeVisible();
  await expect(page.getByText("1 dinners selected · 1 saved only")).toBeVisible();

  await page.getByRole("button", { name: "Accept weekly menu", exact: true }).click();
  const dialog = page.getByRole("dialog");

  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Accept weekly menu", exact: true }).click();
  await expect(page.getByText("Menu accepted", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Menu accepted", { exact: true })).toBeVisible();
  await expect(dinnerCard.getByRole("button", { name: "More servings" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add recipe", exact: true })).toHaveCount(0);
  // The accepted proposal stays closed, and leads to that week's dinners to edit them.
  await page.getByRole("link", { name: "Edit this week's dinners", exact: true }).click();
  await expect(page).toHaveURL(/\/\?week=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("heading", { name: "This week's dinners" })).toBeVisible();
  await expect(page.locator("[data-cooked]").filter({ hasText: dinner })).toBeVisible();
  await page.goBack();

  // Weekly planning hands over to the grocery list, which shows the changes before any is made.
  await page.getByRole("link", { name: "Update groceries", exact: true }).click();
  await expect(page).toHaveURL(/\/groceries\?week=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByText(/Amount unspecified: flour/)).toBeVisible();
  // Every change is counted and listed, each with the recipe it comes from.
  const changes = page.getByTestId("weekly-changes").getByRole("listitem");

  await expect(changes.first()).toBeVisible();
  await expect(page.getByText(`${await changes.count()} changes`, { exact: true })).toBeVisible();
  await expect(changes.filter({ hasText: `Recipe: ${dinner}` })).toHaveCount(2);
  await page.getByRole("button", { name: "Apply grocery changes" }).click();
  await expect(page.getByText("Grocery changes applied.")).toBeVisible();
  await expect(page.getByTestId("grocery-row").filter({ hasText: "flour" })).toBeVisible();
  await page.getByRole("button", { name: "Preview grocery changes" }).click();
  await expect(page.getByText("No grocery changes needed.")).toBeVisible();

  // A recipe change to something already bought is not made for the household, but is shown.
  const flour = page.getByTestId("grocery-row").filter({ hasText: "flour" });

  await flour.locator('[data-slot="checkbox"]').first().click();
  // A ticked row folds into the done row, so the server is asked whether the tick landed.
  await expect.poll(async () => (await readOwnerGrocery("flour"))?.isDone).toBe(true);
  const { baseURL, ownerCookies } = aiStack;
  const recipe = (await readRecipe(baseURL, ownerCookies, dinnerId))!;

  await callTrpc(baseURL, ownerCookies, "recipes.update", {
    id: dinnerId,
    version: recipe.version,
    data: {
      recipeIngredients: recipe.recipeIngredients.map((line) =>
        line.ingredientName === "flour" ? { ...line, amount: 300, unit: "g" } : line
      ),
    },
  });
  await waitForRecipe(baseURL, ownerCookies, dinnerId, (saved) => saved.version > recipe.version);

  await page.reload();
  const conflicts = page.getByTestId("weekly-conflicts");

  await expect(conflicts.getByText("Needs your attention")).toBeVisible();
  await expect(conflicts.getByText("Changed in the recipes")).toBeVisible();
  await expect(conflicts.getByText("Why: flour is already marked as bought.")).toBeVisible();
  await expect(conflicts.getByText(`Recipe: ${dinner}`)).toBeVisible();
  await expect(conflicts.getByText(/^On your list now: .*flour$/)).toBeVisible();
  await expect(conflicts.getByText(/^The recipes now ask for: 450.*flour$/)).toBeVisible();
  await expect(page.getByText("Nothing can be applied automatically.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply grocery changes" })).toBeDisabled();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("weekly-reconciliation")).toHaveCount(0);

  // The heading counts what is shown under it: one group while grouped, each grocery when not.
  const butter = page.getByTestId("grocery-row").filter({ hasText: "butter" });

  await expect(page.getByTestId("grocery-row").filter({ hasText: "salt" })).toBeVisible();
  const counted = await headingCount(page);

  await callTrpc(baseURL, ownerCookies, "groceries.create", [
    { id: randomUUID(), name: "butter", unit: "gram", amount: 100 },
    { id: randomUUID(), name: "butter", unit: "kilogram", amount: 1 },
  ]);
  await page.reload();
  await expect(butter).toHaveCount(1);
  await expect.poll(() => headingCount(page)).toBe(counted + 1);

  await setDevicePreferences(baseURL, ownerCookies, "desktop", { groceryGroupSimilar: false });
  await page.reload();
  await expect(butter).toHaveCount(2);
  await expect.poll(() => headingCount(page)).toBe(counted + 2);
  await clearDevicePreferences();
});
