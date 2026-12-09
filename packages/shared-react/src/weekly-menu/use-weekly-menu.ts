"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { usePlatform } from "../platform";
import { useTRPC } from "../trpc";

/** The household's dinners for one ISO week, and the writes on them. No realtime in V1: a write refetches. */
export function useWeeklyMenu(weekStart: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { showError, toast } = usePlatform();
  const listKey = trpc.weeklyMenu.list.queryKey({ weekStart });
  const query = useQuery(trpc.weeklyMenu.list.queryOptions({ weekStart }));
  const options = {
    onError: (error: unknown) =>
      showError(error, "weekly-menu", toast.translate("weeklyMenu.error")),
    // A cooked mark also touches the calendar, whose queries refetch on their own.
    onSettled: () => queryClient.invalidateQueries({ queryKey: listKey }),
  };
  const add = useMutation(trpc.weeklyMenu.add.mutationOptions(options));
  const updateServings = useMutation(trpc.weeklyMenu.updateServings.mutationOptions(options));
  const remove = useMutation(trpc.weeklyMenu.remove.mutationOptions(options));
  const markCooked = useMutation(trpc.weeklyMenu.markCooked.mutationOptions(options));
  const undoCooked = useMutation(trpc.weeklyMenu.undoCooked.mutationOptions(options));

  return {
    items: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    add: (recipeId: string) => add.mutate({ weekStart, recipeId }),
    updateServings: (id: string, targetServings: number) =>
      updateServings.mutate({ id, targetServings }),
    remove: (id: string) => remove.mutate({ id }),
    markCooked: (id: string, cookedOn: string) => markCooked.mutate({ id, cookedOn }),
    undoCooked: (id: string) => undoCooked.mutate({ id }),
    isWriting:
      add.isPending ||
      updateServings.isPending ||
      remove.isPending ||
      markCooked.isPending ||
      undoCooked.isPending,
  };
}
