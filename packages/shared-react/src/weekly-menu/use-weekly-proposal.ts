"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "../trpc";

/** Shared proposal reads and mutations; accepted dinners also invalidate the weekly menu. */
export function useWeeklyProposal(weekStart: string) {
  const trpc = useTRPC();
  const client = useQueryClient();
  const queryKey = trpc.weeklyProposals.get.queryKey({ weekStart });
  const query = useQuery(
    trpc.weeklyProposals.get.queryOptions({ weekStart }, { refetchInterval: 10000 })
  );
  const refresh = () => client.invalidateQueries({ queryKey });
  const create = useMutation(trpc.weeklyProposals.create.mutationOptions({ onSettled: refresh }));
  const edit = useMutation(trpc.weeklyProposals.edit.mutationOptions({ onSettled: refresh }));
  const accept = useMutation(
    trpc.weeklyProposals.accept.mutationOptions({
      onSettled: async () => {
        await Promise.all([
          refresh(),
          client.invalidateQueries({ queryKey: trpc.weeklyMenu.list.queryKey({ weekStart }) }),
        ]);
      },
    })
  );
 
  return { query, create, edit, accept };
}
