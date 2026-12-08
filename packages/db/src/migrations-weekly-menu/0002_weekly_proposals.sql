CREATE TABLE "weekly_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "household_id" uuid NOT NULL REFERENCES "households"("id") ON DELETE cascade,
  "week_start" date NOT NULL,
  "status" text DEFAULT 'proposed' NOT NULL,
  "accepted_at" timestamp with time zone,
  "accepted_by" text REFERENCES "user"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  CONSTRAINT "weekly_proposals_household_week_key" UNIQUE ("household_id", "week_start"),
  CONSTRAINT "weekly_proposals_status_check" CHECK ("status" IN ('proposed', 'accepted')),
  CONSTRAINT "weekly_proposals_acceptance_check" CHECK (("status" = 'accepted') = ("accepted_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "weekly_proposal_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "proposal_id" uuid NOT NULL REFERENCES "weekly_proposals"("id") ON DELETE cascade,
  "recipe_id" uuid REFERENCES "recipes"("id") ON DELETE set null,
  "imported_for_proposal" boolean DEFAULT false NOT NULL,
  "selected" boolean DEFAULT false NOT NULL,
  "save_recipe" boolean DEFAULT false NOT NULL,
  "target_servings" integer DEFAULT 2 NOT NULL,
  "planning_note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  CONSTRAINT "weekly_proposal_items_recipe_key" UNIQUE ("proposal_id", "recipe_id"),
  CONSTRAINT "weekly_proposal_items_target_positive" CHECK ("target_servings" > 0)
);
