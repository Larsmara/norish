"use client";

import { useState } from "react";
import Panel from "@/components/Panel/Panel";
import { Input } from "@heroui/react";
import { useTranslations } from "next-intl";

import { useRecipeListSubscription, useRecipesQuery } from "@norish/shared-react/recipes";
import { addBasePath } from "@norish/shared/lib/base-path";

type RecipePickerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Recipes already on the week's menu, not offered again. */
  taken: Set<string>;
  onPick: (recipeId: string) => void;
};

function PickerContent({ taken, onPick }: Pick<RecipePickerProps, "taken" | "onPick">) {
  const t = useTranslations("weeklyMenu");
  const [search, setSearch] = useState("");
  const { recipes, isLoading } = useRecipesQuery({ search: search.trim() || undefined });
  const offered = recipes.filter((recipe) => !taken.has(recipe.id));

  useRecipeListSubscription();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Input
        fullWidth
        placeholder={t("pickerSearch")}
        style={{ fontSize: "16px" }}
        value={search}
        variant="secondary"
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {!isLoading && offered.length === 0 ? (
          <div className="text-muted p-4 text-center text-base">{t("pickerEmpty")}</div>
        ) : (
          offered.map((recipe) => (
            <button
              key={recipe.id}
              className="hover:bg-surface-secondary flex w-full items-center gap-3 rounded-md px-2 py-2 text-left"
              type="button"
              onClick={() => onPick(recipe.id)}
            >
              <span className="bg-surface-tertiary relative h-14 w-14 shrink-0 overflow-hidden rounded-md">
                {recipe.image && (
                  <img
                    alt=""
                    className="h-full w-full object-cover"
                    src={addBasePath(recipe.image)}
                  />
                )}
              </span>
              <span className="min-w-0 truncate text-base font-medium">{recipe.name}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/** A small recipe picker for the weekly menu (the planner's own is tied to a calendar slot). */
export default function RecipePicker({ open, onOpenChange, taken, onPick }: RecipePickerProps) {
  const t = useTranslations("weeklyMenu");

  return (
    <Panel
      open={open}
      panelClassName="h-[80dvh]"
      title={t("pickerTitle")}
      onOpenChange={onOpenChange}
    >
      <Panel.Body fills>
        <PickerContent
          taken={taken}
          onPick={(id) => {
            onPick(id);
            onOpenChange(false);
          }}
        />
      </Panel.Body>
    </Panel>
  );
}
