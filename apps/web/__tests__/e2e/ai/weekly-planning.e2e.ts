import { seedRecipe } from "./cookbooks-support";
import { expect, test } from "./fixture";

test("weekly planning: choose dinners and save-only recipes, then accept", async ({ page }) => {
  const dinner = `Proposal dinner ${Date.now()}`;
  const saved = `Proposal saved ${Date.now()}`;

  await seedRecipe(dinner, ["flour", "salt"]);
  await seedRecipe(saved);
  await page.goto("/weekly-planning");
  await expect(page.getByRole("heading", { name: "Weekly planning" })).toBeVisible();
  await page.getByRole("button", { name: "Add recipe", exact: true }).click();
  await page.getByRole("button", { name: dinner, exact: true }).click();
  const dinnerCard = page.getByTestId("proposal-card").filter({ hasText: dinner });

  await expect(dinnerCard.getByText("2 servings")).toBeVisible();
  await dinnerCard.getByRole("button", { name: "Dinner", exact: true }).click();
  await expect(dinnerCard.getByRole("button", { name: "Dinner", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await dinnerCard.getByRole("button", { name: "More servings" }).click();
  await expect(dinnerCard.getByText("3 servings")).toBeVisible();

  await page.getByRole("button", { name: "Add recipe", exact: true }).click();
  await page.getByRole("button", { name: saved, exact: true }).click();
  const savedCard = page.getByTestId("proposal-card").filter({ hasText: saved });

  await savedCard.getByRole("button", { name: "Save recipe", exact: true }).click();
  await expect(savedCard.getByRole("button", { name: "Save recipe", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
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
  // Weekly planning hands over to the grocery list, which shows the changes before any is made.
  await page.getByRole("link", { name: "Update groceries", exact: true }).click();
  await expect(page).toHaveURL(/\/groceries\?week=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByText(/Amount unspecified: flour/)).toBeVisible();
  await page.getByRole("button", { name: "Apply grocery changes" }).click();
  await expect(page.getByText("Grocery changes applied.")).toBeVisible();
  await expect(page.getByTestId("grocery-row").filter({ hasText: "flour" })).toBeVisible();
  await page.getByRole("button", { name: "Preview grocery changes" }).click();
  await expect(page.getByText("No grocery changes needed.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("weekly-reconciliation")).toHaveCount(0);
});
