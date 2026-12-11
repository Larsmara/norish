"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useReaderToday } from "@/components/reader-today";
import FallbackImage from "@/components/shared/fallback-image";
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  XMarkIcon,
} from "@heroicons/react/16/solid";
import { PhotoIcon } from "@heroicons/react/24/outline";
import { Button, Card, ScrollShadow } from "@heroui/react";
import { useLocale, useTranslations } from "next-intl";

import { useWeeklyMenu } from "@norish/shared-react/weekly-menu";
import { parseDateKey } from "@norish/shared/lib/helpers";

import RecipePicker from "./recipe-picker";
import { isoWeekNumber, shiftWeek, weekEnd, weekStartOf } from "./week";

type Entry = ReturnType<typeof useWeeklyMenu>["items"][number];

function DinnerCard({
  entry,
  busy,
  onCook,
  onServings,
  onUndo,
  onRemove,
}: {
  entry: Entry;
  busy: boolean;
  onCook: () => void;
  onServings: (servings: number) => void;
  onUndo: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("weeklyMenu");
  const recipeT = useTranslations("recipes.detail");
  const cooked = Boolean(entry.cookedOn);

  return (
    <Card
      className={`relative w-[168px] shrink-0 snap-start overflow-hidden rounded-2xl p-0 ${cooked ? "opacity-60" : ""}`}
      data-cooked={cooked}
      variant="default"
    >
      <Link className="relative block" href={`/recipes/${entry.recipeId}`}>
        <div className="bg-surface-secondary relative h-[110px] w-full overflow-hidden">
          {entry.recipeImage ? (
            <FallbackImage
              alt={entry.recipeName}
              className="absolute inset-0 h-full w-full object-cover"
              fallbackClassName="bg-surface-secondary text-muted absolute inset-0 flex items-center justify-center"
              loading="lazy"
              src={entry.recipeImage}
              variant="hero"
            />
          ) : (
            <div className="text-muted absolute inset-0 flex items-center justify-center">
              <PhotoIcon aria-hidden="true" className="h-10 w-10 opacity-70" />
            </div>
          )}
          {cooked ? (
            <CheckCircleIcon
              aria-label={t("cooked")}
              className="text-success bg-overlay absolute top-2 right-2 h-6 w-6 rounded-full"
            />
          ) : null}
        </div>
        <Card.Content className="px-2.5 py-2">
          <Card.Title
            className="text-foreground line-clamp-2 h-8 text-xs leading-4"
            title={entry.recipeName}
          >
            {entry.recipeName}
          </Card.Title>
        </Card.Content>
      </Link>
      <Button
        isIconOnly
        aria-label={t("remove")}
        className="bg-overlay text-foreground absolute top-2 left-2 z-10 h-7 min-w-7 rounded-full p-0"
        isDisabled={busy}
        size="sm"
        variant="tertiary"
        onPress={onRemove}
      >
        <XMarkIcon aria-hidden="true" className="h-4 w-4" />
      </Button>
      <div className="flex items-center justify-between gap-1 px-2 pb-2">
        <Button
          isIconOnly
          aria-label={recipeT("decreaseServings")}
          isDisabled={busy || entry.targetServings <= 1}
          size="sm"
          variant="tertiary"
          onPress={() => onServings(entry.targetServings - 1)}
        >
          −
        </Button>
        <span className="text-muted text-xs">
          {recipeT("servingsCount", { count: entry.targetServings })}
        </span>
        <Button
          isIconOnly
          aria-label={recipeT("increaseServings")}
          isDisabled={busy || entry.targetServings >= 2147483647}
          size="sm"
          variant="tertiary"
          onPress={() => onServings(entry.targetServings + 1)}
        >
          +
        </Button>
      </div>
      <div className="px-2 pb-2">
        <Button
          fullWidth
          isDisabled={busy}
          size="sm"
          variant={cooked ? "tertiary" : "primary"}
          onPress={cooked ? onUndo : onCook}
        >
          {cooked ? t("undoCooked") : t("markCooked")}
        </Button>
      </div>
    </Card>
  );
}

/** Downstream: the household's weekly dinner menu, Monday to Sunday. */
export default function WeeklyDinners({ initialWeek }: { initialWeek?: string }) {
  const t = useTranslations("weeklyMenu");
  const locale = useLocale();
  const today = useReaderToday();
  const currentWeek = weekStartOf(today);
  const [weekStart, setWeekStart] = useState(initialWeek ?? currentWeek);
  const [pickerOpen, setPickerOpen] = useState(false);
  const menu = useWeeklyMenu(weekStart);
  const taken = useMemo(() => new Set(menu.items.map((i) => i.recipeId)), [menu.items]);
  const format = (key: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(parseDateKey(key));

  return (
    <section aria-labelledby="weekly-dinners-heading" className="flex shrink-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2
            className="text-foreground text-2xl leading-8 font-semibold"
            id="weekly-dinners-heading"
          >
            {t("title")}
          </h2>
          <p className="text-muted mt-1 text-sm">
            {t("week", { week: isoWeekNumber(weekStart) })} ·{" "}
            {t("range", { start: format(weekStart), end: format(weekEnd(weekStart)) })}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Link href="/weekly-planning" className="text-accent px-2 text-sm font-medium">
            {t("planning.title")}
          </Link>
          <Button
            isIconOnly
            aria-label={t("previousWeek")}
            size="sm"
            variant="tertiary"
            onPress={() => setWeekStart(shiftWeek(weekStart, -1))}
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </Button>
          <Button
            isDisabled={weekStart === currentWeek}
            size="sm"
            variant="tertiary"
            onPress={() => setWeekStart(currentWeek)}
          >
            {t("currentWeek")}
          </Button>
          <Button
            isIconOnly
            aria-label={t("nextWeek")}
            size="sm"
            variant="tertiary"
            onPress={() => setWeekStart(shiftWeek(weekStart, 1))}
          >
            <ChevronRightIcon className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <ScrollShadow
        hideScrollBar
        className="-mx-4 snap-x snap-mandatory scroll-px-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:scroll-px-0 sm:px-0"
        orientation="horizontal"
      >
        <div className="flex gap-3">
          {menu.items.map((entry) => (
            <DinnerCard
              key={entry.id}
              busy={menu.isWriting}
              entry={entry}
              onCook={() => menu.markCooked(entry.id, today)}
              onRemove={() => menu.remove(entry.id)}
              onServings={(servings) => menu.updateServings(entry.id, servings)}
              onUndo={() => menu.undoCooked(entry.id)}
            />
          ))}
          <Card
            className="min-h-[190px] w-[168px] shrink-0 snap-start rounded-2xl p-0"
            variant="secondary"
          >
            <button
              className="text-muted flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-center"
              type="button"
              onClick={() => setPickerOpen(true)}
            >
              <PlusIcon className="h-6 w-6" />
              <span className="text-foreground text-xs font-medium">{t("addRecipe")}</span>
              {!menu.isLoading && menu.items.length === 0 ? (
                <span className="text-xs">{t("empty")}</span>
              ) : null}
            </button>
          </Card>
        </div>
      </ScrollShadow>

      <RecipePicker
        open={pickerOpen}
        taken={taken}
        onOpenChange={setPickerOpen}
        onPick={menu.add}
      />

      <a
        className="text-muted self-end text-xs underline"
        href="https://github.com/Larsmara/norish"
        rel="noreferrer"
        target="_blank"
      >
        {t("sourceCode")}
      </a>
    </section>
  );
}
