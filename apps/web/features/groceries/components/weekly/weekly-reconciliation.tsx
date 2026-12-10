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
  const actionable = plan?.changes.some((change) => change.kind !== "preserve");
  const format = (row: { name: string; amount: number | null; unit: string | null }) =>
    [row.amount === null ? t("unknown") : formatAmountUnit(row.amount, row.unit), row.name]
      .filter(Boolean)
      .join(" ");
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
          <ul className="divide-border max-h-80 divide-y overflow-y-auto">
            {plan.changes.map((change) => {
              const row =
                change.kind === "add"
                  ? change.next
                  : change.kind === "remove"
                    ? change.previous.requirement
                    : (change.next ?? change.previous.requirement);

              return (
                <li key={row.key} className="py-2 break-words">
                  <span className="font-medium">{t(change.kind)}: </span>
                  {change.kind !== "add" && change.kind !== "remove" && change.next
                    ? `${format(change.previous.requirement)} → ${format(change.next)}`
                    : format(row)}
                  {plan.pantryKeys.includes(row.key) && (
                    <span className="text-muted ml-2 text-sm">{t("pantry")}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {plan.changes.some((change) => change.kind === "preserve") && (
            <p className="text-muted text-sm">{t("protected")}</p>
          )}
        </>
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
            isDisabled={busy || !plan || !actionable}
            onPress={() => plan && apply.mutate({ weekStart, token: plan.token })}
          >
            {t("apply")}
          </Button>
        )}
      </div>
    </Card>
  );
}
