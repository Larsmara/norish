"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "../trpc";

export function useWeeklyGroceries(weekStart: string) {
  const trpc = useTRPC();
  const client = useQueryClient();
  // A preview is only good for the moment it was read: it is never kept, and never re-read
  // under the reader, so the token they apply is the one for the changes in front of them.
  const preview = useQuery(
    trpc.weeklyProposals.groceryPreview.queryOptions(
      { weekStart },
      { gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, retry: false }
    )
  );
  const apply = useMutation(
    trpc.weeklyProposals.groceryApply.mutationOptions({
      onSuccess: async () => {
        await client.invalidateQueries({ queryKey: trpc.groceries.list.queryKey() });
      },
    })
  );
  return { preview, apply };
}
