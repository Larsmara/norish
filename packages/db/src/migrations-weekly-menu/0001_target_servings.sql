ALTER TABLE "weekly_menu_items" ADD COLUMN "target_servings" integer DEFAULT 2 NOT NULL;
--> statement-breakpoint
ALTER TABLE "weekly_menu_items" ADD CONSTRAINT "weekly_menu_items_target_servings_positive" CHECK ("target_servings" > 0);
