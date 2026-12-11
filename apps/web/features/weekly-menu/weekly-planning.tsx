"use client";

import { useState } from "react";
import Link from "next/link";
import { useReaderToday } from "@/components/reader-today";
import ConfirmModal from "@/components/shared/confirm-modal";
import FallbackImage from "@/components/shared/fallback-image";
import { Button, buttonVariants, Card, Checkbox, Label } from "@heroui/react";
import { useLocale, useTranslations } from "next-intl";

import { useWeeklyProposal } from "@norish/shared-react/weekly-menu";
import { parseDateKey } from "@norish/shared/lib/helpers";

import RecipePicker from "./recipe-picker";
import { isoWeekNumber, shiftWeek, weekEnd, weekStartOf } from "./week";

/** One of a card's two choices, drawn as a checkbox so it reads as one that can be changed. */
function Choice({
  label,
  isSelected,
  isDisabled,
  onChange,
}: {
  label: string;
  isSelected: boolean;
  isDisabled: boolean;
  onChange: (isSelected: boolean) => void;
}) {
  return (
    <Checkbox
      isDisabled={isDisabled}
      isSelected={isSelected}
      variant="secondary"
      onChange={onChange}
    >
      <Checkbox.Content className="min-h-8 items-center">
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
        <Label>{label}</Label>
      </Checkbox.Content>
    </Checkbox>
  );
}

export default function WeeklyPlanning() {
  const t = useTranslations("weeklyMenu");
  const recipeT = useTranslations("recipes.detail");
  const locale = useLocale();
  const today = useReaderToday();
  const currentWeek = weekStartOf(today);
  const [weekStart, setWeekStart] = useState(currentWeek);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmationVersion, setConfirmationVersion] = useState<number | null>(null);
  const { query, create, edit, accept } = useWeeklyProposal(weekStart);
  const proposal = query.data;
  const items = proposal?.items ?? [];
  const selected = items.filter((item) => item.selected).length;
  const saved = items.filter((item) => !item.selected && item.saveRecipe).length;
  const accepted = proposal?.status === "accepted";
  const busy = create.isPending || edit.isPending || accept.isPending;
  const failed = query.isError || create.isError || edit.isError || accept.isError;
  const taken = new Set(items.flatMap((item) => item.recipeId ?? []));
  const format = (key: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(parseDateKey(key));
  const navigate = (week: string) => {
    create.reset();
    edit.reset();
    accept.reset();
    setConfirmationVersion(null);
    setPickerOpen(false);
    setWeekStart(week);
  };
  const pick = (recipeId: string) => {
    if (busy || accepted || query.isError || query.isLoading) return;
    if (!proposal) {
      create.mutate({ weekStart, recipeIds: [recipeId] });

      return;
    }
    edit.mutate({ weekStart, version: proposal.version, edit: { kind: "add", recipeId } });
  };
  type Item = (typeof items)[number];

  function update(
    item: Item,
    patch: Partial<Pick<Item, "selected" | "saveRecipe" | "targetServings">>
  ) {
    if (!proposal || busy || accepted) return;
    edit.mutate({
      weekStart,
      version: proposal.version,
      edit: {
        kind: "update",
        itemId: item.id,
        selected: item.selected,
        saveRecipe: item.saveRecipe,
        targetServings: item.targetServings,
        planningNote: item.planningNote,
        ...patch,
      },
    });
  }

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-foreground text-3xl font-semibold">{t("planning.title")}</h1>
          <p className="text-muted mt-1 text-sm">{t("planning.description")}</p>
          <p className="text-muted mt-2 text-sm">
            {t("week", { week: isoWeekNumber(weekStart) })} ·{" "}
            {t("range", { start: format(weekStart), end: format(weekEnd(weekStart)) })}
          </p>
        </div>
        <div className="flex gap-1">
          <Button
            aria-label={t("previousWeek")}
            isDisabled={busy}
            variant="tertiary"
            onPress={() => navigate(shiftWeek(weekStart, -1))}
          >
            ‹
          </Button>
          <Button
            isDisabled={busy || weekStart === currentWeek}
            variant="tertiary"
            onPress={() => navigate(currentWeek)}
          >
            {t("currentWeek")}
          </Button>
          <Button
            aria-label={t("nextWeek")}
            isDisabled={busy}
            variant="tertiary"
            onPress={() => navigate(shiftWeek(weekStart, 1))}
          >
            ›
          </Button>
        </div>
      </header>

      {accept.data?.cleanupFailed && (
        <p role="alert" className="text-danger">
          {t("planning.cleanupFailed")}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-danger">
          {t("planning.error")}
        </p>
      )}
      {query.isLoading ? (
        <p role="status" className="text-muted">
          {t("planning.loading")}
        </p>
      ) : (
        !query.isError && (
          <>
            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-semibold">
                  {accepted ? t("planning.accepted") : t("planning.review")}
                </p>
                <p className="text-muted text-sm">{t("planning.counts", { selected, saved })}</p>
              </div>
              {accepted && (
                <div className="flex flex-wrap gap-2">
                  {/* The proposal is closed; the week's dinners are still edited on the dashboard. */}
                  <Link
                    className={buttonVariants({ variant: "secondary" })}
                    href={`/?week=${weekStart}`}
                  >
                    {t("planning.editDinners")}
                  </Link>
                  <Link
                    className={buttonVariants({ variant: "primary" })}
                    href={`/groceries?week=${weekStart}`}
                  >
                    {t("groceries.generate")}
                  </Link>
                </div>
              )}
              {!accepted && (
                <div className="flex flex-wrap gap-2">
                  <Button isDisabled={busy} variant="secondary" onPress={() => setPickerOpen(true)}>
                    {t("addRecipe")}
                  </Button>
                  <Button
                    isDisabled={busy || !proposal || items.length === 0}
                    onPress={() => setConfirmationVersion(proposal?.version ?? null)}
                  >
                    {t("planning.accept")}
                  </Button>
                </div>
              )}
            </Card>

            {items.length === 0 && <p className="text-muted">{t("planning.empty")}</p>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((item) => (
                <Card
                  key={item.id}
                  className={`overflow-hidden rounded-2xl p-0 ${item.selected ? "ring-accent ring-2" : ""}`}
                  data-testid="proposal-card"
                >
                  {item.recipeId && (
                    <Link
                      href={`/recipes/${item.recipeId}`}
                      className="block"
                      aria-label={item.recipeName ?? t("planning.unavailable")}
                    >
                      {item.recipeImage ? (
                        <FallbackImage
                          alt={item.recipeName ?? ""}
                          className="aspect-video w-full object-cover"
                          src={item.recipeImage}
                          variant="hero"
                        />
                      ) : (
                        <div className="bg-surface-secondary aspect-video" />
                      )}
                    </Link>
                  )}
                  <Card.Content className="flex flex-col gap-3 p-4">
                    <Card.Title>{item.recipeName ?? t("planning.unavailable")}</Card.Title>
                    {item.planningNote && <p className="text-muted text-sm">{item.planningNote}</p>}
                    <div className="flex flex-wrap gap-x-5 gap-y-2">
                      <Choice
                        isDisabled={busy || accepted || !item.recipeId}
                        isSelected={item.selected}
                        label={t("planning.dinner")}
                        onChange={(selected) => update(item, { selected })}
                      />
                      <Choice
                        isDisabled={busy || accepted || !item.recipeId}
                        isSelected={item.saveRecipe}
                        label={t("planning.save")}
                        onChange={(saveRecipe) => update(item, { saveRecipe })}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <Button
                        isIconOnly
                        aria-label={recipeT("decreaseServings")}
                        isDisabled={busy || accepted || !item.recipeId || item.targetServings <= 1}
                        size="sm"
                        variant="tertiary"
                        onPress={() => update(item, { targetServings: item.targetServings - 1 })}
                      >
                        −
                      </Button>
                      <span>{recipeT("servingsCount", { count: item.targetServings })}</span>
                      <Button
                        isIconOnly
                        aria-label={recipeT("increaseServings")}
                        isDisabled={
                          busy || accepted || !item.recipeId || item.targetServings >= 2147483647
                        }
                        size="sm"
                        variant="tertiary"
                        onPress={() => update(item, { targetServings: item.targetServings + 1 })}
                      >
                        +
                      </Button>
                    </div>
                    {!accepted && (
                      <Button
                        isDisabled={busy}
                        size="sm"
                        variant="tertiary"
                        onPress={() => {
                          if (proposal)
                            edit.mutate({
                              weekStart,
                              version: proposal.version,
                              edit: { kind: "remove", itemId: item.id },
                            });
                        }}
                      >
                        {t("remove")}
                      </Button>
                    )}
                  </Card.Content>
                </Card>
              ))}
            </div>
          </>
        )
      )}
      <RecipePicker open={pickerOpen} taken={taken} onOpenChange={setPickerOpen} onPick={pick} />
      <ConfirmModal
        isOpen={confirmationVersion !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmationVersion(null);
        }}
        title={t("planning.accept")}
        confirm={
          <Button
            isDisabled={busy || !proposal || accepted || confirmationVersion !== proposal.version}
            onPress={() => {
              if (confirmationVersion !== null) {
                accept.mutate({ weekStart, version: confirmationVersion });
                setConfirmationVersion(null);
              }
            }}
          >
            {t("planning.accept")}
          </Button>
        }
      >
        <p>{t("planning.confirm", { selected, saved })}</p>
        {confirmationVersion !== proposal?.version && <p role="alert">{t("planning.error")}</p>}
      </ConfirmModal>
    </section>
  );
}
