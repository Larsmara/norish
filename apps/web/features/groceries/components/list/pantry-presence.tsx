"use client";

import type { ReactNode } from "react";
import { createContext, useContext } from "react";
import { useTranslations } from "next-intl";

import type { GroceryDto, PantryIngredientDto } from "@norish/shared/contracts";
import { usePantryQuery } from "@norish/shared-react/groceries";
import { inPantry } from "@norish/shared/lib/shopping-list";

const NOTHING_KEPT: PantryIngredientDto[] = [];
const KeptFoods = createContext<PantryIngredientDto[]>(NOTHING_KEPT);

/** One read of the Pantry for every row of the list. */
export function PantryPresence({ children }: { children: ReactNode }) {
  const { items, isRead } = usePantryQuery();

  return <KeptFoods.Provider value={isRead ? items : NOTHING_KEPT}>{children}</KeptFoods.Provider>;
}

/**
 * Says the Pantry keeps a food that is still to buy. A note only: it holds no amount, so it never
 * takes a line off the list or ticks it.
 */
export function PantryMark({ groceries }: { groceries: GroceryDto[] }) {
  const kept = useContext(KeptFoods);
  const t = useTranslations("groceries.item");
  const toBuy = groceries.filter((grocery) => !grocery.isDone);

  if (kept.length === 0 || !inPantry(kept, toBuy)) return null;

  return (
    <span className="text-muted mt-0.5 text-xs" data-testid="grocery-in-pantry">
      {t("inPantry")}
    </span>
  );
}
