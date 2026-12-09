"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTRPC, useTRPCClient } from "../trpc";

export function useWeeklyGroceries(weekStart: string) {
  const trpc = useTRPC();
  const rpc = useTRPCClient();
  const client = useQueryClient();
  const preview = useMutation({
    mutationFn: () => rpc.weeklyProposals.groceryPreview.query({ weekStart }),
  });
  const apply = useMutation(
    trpc.weeklyProposals.groceryApply.mutationOptions({
      onSuccess: async () => {
        await client.invalidateQueries({ queryKey: trpc.groceries.list.queryKey() });
      },
    })
  );
  return { preview, apply };
}
