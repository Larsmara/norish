"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card } from "@heroui/react";
import { useTranslations } from "next-intl";

import { useWeeklyGroceries } from "@norish/shared-react/weekly-menu";

export default function WeeklyGroceries({ weekStart }: { weekStart: string }) {
  const t = useTranslations("weeklyMenu.groceries");
  const { preview, apply } = useWeeklyGroceries(weekStart);
  const [excluded, setExcluded] = useState<string[]>([]);
  const plan = preview.data;
  const busy = preview.isPending || apply.isPending;
  const actionable = plan?.changes.some((change) => change.kind !== "preserve");
  const format = (row: { name: string; amount: number | null; unit: string | null }) =>
    [row.amount === null ? t("unknown") : row.amount, row.unit, row.name]
      .filter((value) => value !== null && value !== "")
      .join(" ");

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("title")}</h2>
          <p className="text-muted text-sm">{t("description")}</p>
        </div>
        <Button
          isDisabled={busy}
          variant="secondary"
          onPress={() => {
            apply.reset();
            setExcluded([]);
            preview.mutate();
          }}
        >
          {t("preview")}
        </Button>
      </div>
      {(preview.isError || apply.isError) && (
        <p role="alert" className="text-danger">
          {t("error")}
        </p>
      )}
      {apply.isSuccess && (
        <p role="status">
          {t("success")}{" "}
          <Link href="/groceries" className="text-accent">
            {t("open")}
          </Link>
        </p>
      )}
      {plan && !apply.isSuccess && !preview.isPending && (
        <>
          {plan.changes.length === 0 && <p role="status">{t("unchanged")}</p>}
          <ul className="divide-border divide-y">
            {plan.changes.map((change) => {
              const row =
                change.kind === "add"
                  ? change.next
                  : change.kind === "remove"
                    ? change.previous.requirement
                    : (change.next ?? change.previous.requirement);
              const key = row.key;
              const pantry = plan.pantryKeys.includes(key);
              return (
                <li key={key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <span className="font-medium">{t(change.kind)}: </span>
                    {change.kind !== "add" && change.kind !== "remove" && change.next
                      ? format(change.previous.requirement) + " → " + format(change.next)
                      : format(row)}
                    {pantry && <span className="text-muted ml-2 text-sm">{t("pantry")}</span>}
                  </div>
                  {change.kind === "add" && pantry && (
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={excluded.includes(key)}
                        disabled={busy}
                        onChange={(event) =>
                          setExcluded((old) =>
                            event.target.checked ? [...old, key] : old.filter((id) => id !== key)
                          )
                        }
                      />
                      {t("exclude")}
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
          {plan.changes.some((change) => change.kind === "preserve") && (
            <p className="text-muted text-sm">{t("protected")}</p>
          )}
          <Button
            isDisabled={busy || !actionable || apply.isError || preview.isError}
            onPress={() => apply.mutate({ weekStart, token: plan.token, excluded })}
          >
            {t("apply")}
          </Button>
        </>
      )}
    </Card>
  );
}
