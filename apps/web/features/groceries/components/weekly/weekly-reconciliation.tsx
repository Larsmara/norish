"use client";

import { useUnitFormatter } from "@/hooks/use-unit-formatter";
import { Button, Card } from "@heroui/react";
import { useTranslations } from "next-intl";

import { useWeeklyGroceries } from "@norish/shared-react/weekly-menu";

/**
 * What an accepted weekly menu would change on this list, shown above it until the household
 * applies it or closes it. Nothing is written before they apply.
 */
export function WeeklyReconciliation({
  weekStart,
  onClose,
}: {
  weekStart: string;
  onClose: () => void;
}) {
  const t = useTranslations("weeklyMenu.groceries");
  const { formatAmountUnit } = useUnitFormatter();
  const { preview, apply } = useWeeklyGroceries(weekStart);
  const plan = preview.data;
  const busy = preview.isFetching || apply.isPending;
  const failed = preview.isError || apply.isError;
  const changes = plan?.changes.filter((change) => change.kind !== "conflict") ?? [];
  const conflicts = plan?.changes.filter((change) => change.kind === "conflict") ?? [];
  const format = (row: { name: string; amount: number | null; unit: string | null }) =>
    [row.amount === null ? t("unknown") : formatAmountUnit(row.amount, row.unit), row.name]
      .filter(Boolean)
      .join(" ");
  const pantry = (key: string) =>
    plan?.pantryKeys.includes(key) && (
      <span className="text-muted ml-2 text-sm">{t("pantry")}</span>
    );
  // Two recipes ask for lines that read alike, so each says which recipe it comes from.
  const source = (key: string) => {
    const name = plan?.recipeNames[key.split(":", 1)[0]!];

    return (
      <p className="text-muted text-sm">{name ? t("recipe", { name }) : t("recipeUnavailable")}</p>
    );
  };
  const refresh = () => {
    apply.reset();
    void preview.refetch();
  };

  return (
    <Card className="mb-4 flex flex-col gap-3 p-4" data-testid="weekly-reconciliation">
      <div>
        <h2 className="font-semibold">{t("title")}</h2>
        <p className="text-muted text-sm">{t("description")}</p>
      </div>
      {preview.isLoading && (
        <p className="text-muted text-sm" role="status">
          {t("loading")}
        </p>
      )}
      {failed && (
        <p className="text-danger" role="alert">
          {t("error")}
        </p>
      )}
      {apply.isSuccess && <p role="status">{t("success")}</p>}
      {plan && !apply.isSuccess && !failed && (
        <>
          {plan.changes.length === 0 && <p role="status">{t("unchanged")}</p>}
          {changes.length === 0 && conflicts.length > 0 && (
            <p role="status">{t("onlyConflicts")}</p>
          )}
          {changes.length > 0 && (
            <p className="text-sm font-medium">{t("count", { count: changes.length })}</p>
          )}
          <ul className="divide-border divide-y" data-testid="weekly-changes">
            {changes.map((change) => {
              const row = change.kind === "remove" ? change.previous.requirement : change.next;

              return (
                <li key={`${change.kind}:${row.key}`} className="py-2 break-words">
                  <span className="font-medium">{t(change.kind)}: </span>
                  {change.kind === "update"
                    ? `${format(change.previous.requirement)} → ${format(change.next)}`
                    : format(row)}
                  {pantry(row.key)}
                  {source(row.key)}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {/* Applying settles none of these, so they stay after it too. */}
      {conflicts.length > 0 && !failed && (
        <section
          aria-labelledby="weekly-conflicts"
          className="border-warning rounded-lg border p-3"
          data-testid="weekly-conflicts"
        >
          <h3 className="font-semibold" id="weekly-conflicts">
            {t("conflicts")} ({conflicts.length})
          </h3>
          <p className="text-muted text-sm">{t("conflictsHint")}</p>
          <ul className="divide-border mt-2 divide-y">
            {conflicts.map((conflict) => {
              const row = conflict.next ?? conflict.previous.requirement;
              // What the list says now, which the household may have changed since it was added.
              const listed = plan?.listRows[conflict.previous?.groceryId ?? ""];

              return (
                <li key={`${conflict.issue}:${row.key}`} className="py-2 break-words">
                  <span className="font-medium">{t(`issue.${conflict.issue}`)}: </span>
                  {/* A changed row's new amount is said below, beside what was listed. */}
                  {conflict.issue !== "changed"
                    ? format(row)
                    : listed
                      ? row.name
                      : format(conflict.previous.requirement)}
                  {pantry(row.key)}
                  {source(row.key)}
                  {listed && <p className="text-sm">{t("onList", { row: format(listed) })}</p>}
                  {conflict.issue === "changed" && (
                    <p className="text-sm">{t("recipesAsk", { row: format(conflict.next) })}</p>
                  )}
                  <p className="text-muted text-sm">
                    {t(`cause.${conflict.cause}`, { name: conflict.blockedBy.requirement.name })}
                  </p>
                  <p className="text-sm">{t(`action.${conflict.issue}`)}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button isDisabled={apply.isPending} variant="tertiary" onPress={onClose}>
          {t("close")}
        </Button>
        {(failed || apply.isSuccess) && (
          <Button isDisabled={busy} variant="secondary" onPress={refresh}>
            {t("preview")}
          </Button>
        )}
        {!apply.isSuccess && !failed && (
          <Button
            isDisabled={busy || !plan || changes.length === 0}
            onPress={() => plan && apply.mutate({ weekStart, token: plan.token })}
          >
            {t("apply")}
          </Button>
        )}
      </div>
    </Card>
  );
}
