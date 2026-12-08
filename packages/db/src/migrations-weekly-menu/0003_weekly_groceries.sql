CREATE TABLE "weekly_grocery_contributions" (
  "household_id" uuid NOT NULL REFERENCES "households"("id") ON DELETE cascade,
  "week_start" date NOT NULL,
  "key" text NOT NULL,
  "name" text NOT NULL,
  "unit" text,
  "amount" numeric(10,3),
  "grocery_id" uuid,
  "version" integer,
  PRIMARY KEY ("household_id", "week_start", "key")
);
