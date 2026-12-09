"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chip } from "@heroui/react";
import { motion, useMotionValue } from "motion/react";

import {
  allergenSet,
  dedupeTagsByName,
  isAllergenTag,
  sortTagsWithAllergyPriority,
} from "@norish/shared/lib/helpers";

interface RecipeTagsProps {
  tags: { name: string }[];
  /** List of allergy tag names - these will be styled as warnings and sorted first */
  allergies?: string[];
}

export default function RecipeTags({ tags, allergies = [] }: RecipeTagsProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragLimit, setDragLimit] = useState(0);
  const x = useMotionValue(0);

  // Pre-compute allergySet for O(1) lookups
  const allergySet = useMemo(() => allergenSet(allergies), [allergies]);

  // Sort tags: allergens first, then rest alphabetically
  const sortedTags = useMemo(() => {
    return sortTagsWithAllergyPriority(dedupeTagsByName(tags), allergies);
  }, [tags, allergies]);

  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;

    const update = () => {
      const limit = Math.max(0, el.scrollWidth - el.offsetWidth);

      setDragLimit(limit);
      if (limit === 0) x.jump(0);
      else if (x.get() < -limit) x.jump(-limit);
    };

    update();

    const observer = new ResizeObserver(update);

    observer.observe(el);
    for (const child of el.children) observer.observe(child);

    return () => observer.disconnect();
  }, [tags, x]);

  const canScroll = dragLimit > 0;

  return (
    <div
      className={`absolute inset-x-0 bottom-0 z-30 overflow-hidden p-2 ${canScroll ? "" : "pointer-events-none"}`}
      role="presentation"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      // The card is a link: without this a mouse drag starts the browser's link drag instead.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (canScroll) e.stopPropagation();
      }}
    >
      <motion.div
        ref={containerRef}
        className={`flex gap-2 ${canScroll ? "cursor-grab active:cursor-grabbing" : ""}`}
        drag={canScroll ? "x" : false}
        dragConstraints={{ left: -dragLimit, right: 0 }}
        dragElastic={0.1}
        style={{ x }}
      >
        {sortedTags.map((t) => {
          const isAllergen = isAllergenTag(t.name, allergySet);

          return (
            <Chip
              key={t.name.toLowerCase()}
              className={`shrink-0 shadow-md ${
                isAllergen ? "bg-warning text-warning-foreground" : "bg-surface text-foreground"
              }`}
              size="sm"
              variant="soft"
            >
              {t.name}
            </Chip>
          );
        })}
      </motion.div>
    </div>
  );
}
