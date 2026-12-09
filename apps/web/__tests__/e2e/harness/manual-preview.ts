import { randomBytes } from "node:crypto";

import { prepareRepositoryEnvironment } from "./environment";

prepareRepositoryEnvironment();

const { ProductionStack } = await import("./production-stack");
const { userIdOf } = await import("./accounts");
const { seedRecipe } = await import("./recipes");
const { getHouseholdIdForUser } = await import("@norish/db/repositories/households");
const { createWeeklyProposal } = await import("@norish/db/repositories/weekly-proposals");

const host = process.argv[2];
const port = Number(process.argv[3] ?? 20000);

if (
  !host ||
  !/^192\.168\.50\.\d{1,3}$/.test(host) ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535
) {
  throw new Error("Supply the LAN IPv4 address and a valid unprivileged port");
}

const password = randomBytes(18).toString("base64url");
const owner = { email: "preview@norish.test", password, name: "Preview owner" };
const member = {
  email: "preview-member@norish.test",
  password: randomBytes(18).toString("base64url"),
  name: "Preview member",
};

const stack = new ProductionStack({
  project: "offline",
  databaseName: "norish_manual_preview",
  users: [owner, member],
  previewHost: host,
  previewPort: port,
  environment: {
    ALLOW_PRIVATE_ADDRESSES: "false",
    AUTH_RATE_LIMIT_ENABLED: "true",
    AI_ENABLED: "false",
  },
});

let stop!: () => void;
const stopped = new Promise<void>((resolve) => {
  stop = resolve;
});
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
  await stack.start();
  const userId = await userIdOf(owner);
  const householdId = await getHouseholdIdForUser(userId);
  if (!householdId) throw new Error("Preview household missing");
  const recipeIds: string[] = [];
  for (const name of [
    "Lemon salmon with potatoes",
    "Chickpea curry",
    "Mushroom risotto",
    "Tomato and lentil soup",
    "Fish tacos",
    "Roasted vegetable pasta",
    "Sesame tofu bowls",
  ]) {
    recipeIds.push(
      await seedRecipe(
        userId,
        name,
        ["onion", "salt", name.startsWith("Lemon") ? "salmon" : "rice"],
        {
          servings: 4,
          recipeIngredients: [
            { ingredientName: "onion", ingredientId: null, amount: 2, unit: null, order: 0 },
            { ingredientName: "salt", ingredientId: null, amount: null, unit: null, order: 1 },
            {
              ingredientName: name.startsWith("Lemon") ? "salmon" : "rice",
              ingredientId: null,
              amount: 400,
              unit: "g",
              order: 2,
            },
          ],
        }
      )
    );
  }
  const now = new Date();
  now.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
  const weekStart = now.toISOString().slice(0, 10);
  const proposal = await createWeeklyProposal({ householdId, weekStart, recipeIds });
  if (proposal.status !== "ok") throw new Error("Could not seed preview proposal");
  console.log("\nNORISH_PREVIEW_READY");
  console.log(stack.baseURL + "/weekly-planning");
  console.log("Email: " + owner.email);
  console.log("Password: " + password);
  console.log("Press Ctrl+C to destroy the preview.");
  await stopped;
} finally {
  await stack.stop();
}
