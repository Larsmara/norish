// @vitest-environment node
/**
 * Norwegian recipe lines written "food, descriptor", read against a seeded catalogue: a
 * descriptor that is also a food's name elsewhere ("malt") adds no second food, a list of foods
 * still names each, and the products the taxonomy spells otherwise are one food.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { mintTestFood, testHouseholdOf } from "@norish/db/__tests__/helpers/db-test-helpers";
import { RepositoryTestBase } from "@norish/db/__tests__/helpers/repository-test-base";
import { findIngredientAncestors } from "@norish/db/repositories/ingredient-relocation";
import { listPantryIngredientsByHousehold } from "@norish/db/repositories/pantry";
import { mergeIngredients } from "@norish/shared-server/ingredients/catalogue";
import { addToPantry } from "@norish/shared-server/ingredients/pantry";
import {
  forgetSpellingRules,
  knownLineFoods,
  resolveLineFoods,
} from "@norish/shared-server/ingredients/resolver";
import {
  applySeedEntries,
  seedEntriesOf,
} from "@norish/shared-server/ingredients/seed/catalogue-seed";
import { pantryIngredientFor } from "@norish/shared/lib/pantry";

const taxonomy = `
en: nutmeg
nb: muskatnøtt

en: malt
nb: malt

en: cinnamon
da: kanel

en: spice
nb: krydder

en: sour cream
nb: rømme

en: milk
nb: melk, lett

en: pepper
nb: pepper

< en:pepper
en: black pepper
nb: svart pepper

en: beer
nb: øl, sort

en: salt
nb: salt

< en:salt
en: sea salt
nb: havsalt

en: butter
nb: smør

en: oil
nb: olje

en: rapeseed
nb: raps

en: rapeseed oil
nb: rapsolje

en: cream
nb: fløte

en: chicken
nb: kylling

en: chicken broth

en: vegetable broth

en: pasta
nb: pasta

< en:pasta
en: spaghetti
nb: spaghetti

en: chocolate

en: yoghurt

en: ice cream
sv: glass

en: strawberry
sv: jordgubbar

en: coriander
nb: koriander

en: reindeer
de: ren
`;

describe("Norwegian lines written food, descriptor", () => {
  const testBase = new RepositoryTestBase("test_norwegian_lines");
  let userId: string;
  let householdId: string;

  beforeAll(async () => {
    await testBase.setup();
  });

  beforeEach(async () => {
    const [user] = await testBase.beforeEachTest();

    forgetSpellingRules();
    userId = user.id;
    householdId = testHouseholdOf(userId);
    await applySeedEntries(seedEntriesOf(taxonomy));
  });

  afterAll(async () => {
    await testBase.teardown();
  });

  async function foodsOf(text: string) {
    const [read] = await knownLineFoods([text], householdId);

    return read?.foods ?? [];
  }

  const idsOf = async (text: string) => (await foodsOf(text)).map((food) => food.ingredientId);

  it.each([
    ["Muskatnøtt, malt", "muskatnøtt"],
    ["Kanel, malt", "kanel"],
    ["Muskatnøtt, malte", "muskatnøtt"],
    ["Rømme, lett", "rømme"],
    ["Pepper, sort", "svart pepper"],
    ["Pepper, med kvern", "pepper"],
    ["Olje, raps", "rapsolje"],
  ])("reads %s as the one food %s", async (line, food) => {
    await expect(idsOf(line)).resolves.toEqual(await idsOf(food));
  });

  it("adds no spice to a food it does not know", async () => {
    await expect(idsOf("Tacomiks, krydder")).resolves.not.toContain((await idsOf("krydder"))[0]);
  });

  // Norwegian words that name a food in another language, after a name filed as English.
  it.each([
    ["Yoghurt, ren", "yoghurt"],
    ["Pasta, ren", "pasta"],
  ])("reads %s as the one food %s, though the name is also English", async (line, food) => {
    await expect(idsOf(line)).resolves.toEqual(await idsOf(food));
  });

  it("still adds no spice once the unknown food was learnt from an English app", async () => {
    const actor = { userId, householdId, locale: "en" };
    const [first] = await resolveLineFoods(["Tacomiks, krydder"], actor);
    const [again] = await resolveLineFoods(["Tacomiks, krydder"], actor);

    expect(first!.foods).toHaveLength(1);
    expect(again!.foods.map((food) => food.ingredientId)).toEqual(
      first!.foods.map((food) => food.ingredientId)
    );
    await expect(idsOf("Tacomiks, krydder")).resolves.toHaveLength(1);
  });

  it.each([
    ["Salt, pepper", ["salt", "pepper"]],
    ["Salt og pepper", ["salt", "pepper"]],
    ["Smør eller olje", ["smør", "olje"]],
    ["Pasta, spaghetti", ["spaghetti"]],
    ["Salt, havsalt", ["havsalt"]],
    // Both are English foods, so the list stands.
    ["Chocolate, malt", ["chocolate", "malt"]],
    // "glass" is Swedish for ice cream, so it is no descriptor.
    ["Jordgubbar, glass", ["jordgubbar", "glass"]],
  ])("still reads %s as %j", async (line, foods) => {
    const expected = (await Promise.all(foods.map(idsOf))).flat();

    await expect(idsOf(line)).resolves.toEqual(expected);
  });

  it("keeps a food the household spelled like a descriptor, after an English name", async () => {
    // "neve" is a handful in Norwegian, and here also something this household buys.
    await resolveLineFoods(["neve"], { userId, householdId, locale: "en" });

    await expect(idsOf("Chocolate, neve")).resolves.toEqual([
      ...(await idsOf("chocolate")),
      ...(await idsOf("neve")),
    ]);
    // After a Norwegian name it still only describes.
    await expect(idsOf("Rømme, neve")).resolves.toEqual(await idsOf("rømme"));
  });

  describe("fresh coriander in the Pantry, written with no comma", () => {
    const grocery = () => ({ ingredientName: "Koriander" });

    async function pantryHolding(name: string) {
      await addToPantry(crypto.randomUUID(), { userId, householdId, name });

      return await listPantryIngredientsByHousehold(householdId);
    }

    it.each(["Koriander frisk", "Koriander fersk", "Frisk koriander", "Fersk koriander"])(
      "reads %s as coriander, so a Pantry entry so typed covers a 'Koriander' grocery",
      async (spelling) => {
        const [coriander] = await idsOf("Koriander");
        const pantry = await pantryHolding(spelling);

        expect(pantry.map((item) => item.ingredientId)).toEqual([coriander]);
        expect(
          pantryIngredientFor(pantry, { ingredientId: coriander, ...grocery() })
        ).not.toBeNull();
      }
    );

    // The household's own food from before wins over the added spelling, so its Pantry entry stays
    // apart until a server admin merges that food into coriander.
    it("covers a household's earlier own 'Koriander frisk' once it is merged into coriander", async () => {
      const [coriander] = await idsOf("Koriander");
      const own = await mintTestFood(householdId, "Koriander frisk", { locale: "nb" });
      const before = await pantryHolding("Koriander frisk");

      expect(before.map((item) => item.ingredientId)).toEqual([own.ingredientId]);
      expect(pantryIngredientFor(before, { ingredientId: coriander, ...grocery() })).toBeNull();

      const admin = { userId, householdId, isServerAdmin: true };

      await mergeIngredients(admin, own.ingredientId, coriander!);

      const after = await listPantryIngredientsByHousehold(householdId);

      expect(after.map((item) => item.ingredientId)).toEqual([coriander]);
      expect(pantryIngredientFor(after, { ingredientId: coriander, ...grocery() })).not.toBeNull();
    });
  });

  it("keeps plant-based cream apart from cream, which does not mark it as in the pantry", async () => {
    const [plant] = await idsOf("Fløte, plantebasert");
    const [cream] = await idsOf("fløte");

    expect(plant).toBeDefined();
    expect(plant).not.toBe(cream);
    expect((await findIngredientAncestors([plant!])).get(plant!) ?? []).not.toContain(cream);
    await expect(idsOf("plantefløte")).resolves.toEqual([plant]);
    expect(
      pantryIngredientFor(
        [{ ingredientId: cream!, ancestorIds: [], name: "fløte" }] as never,
        {
          ingredientId: plant!,
          ingredientName: "Fløte, plantebasert",
        } as never
      )
    ).toBeNull();
  });

  it.each([
    ["chicken broth", ["Kraft, kylling", "kyllingkraft", "Kyllingbuljong"]],
    ["vegetable broth", ["Grønnsaksbuljong", "Grønnsakbuljong"]],
  ])("reads every Norwegian spelling of %s as that one food", async (food, spellings) => {
    const expected = await idsOf(food);

    for (const spelling of spellings) await expect(idsOf(spelling)).resolves.toEqual(expected);
  });
});
