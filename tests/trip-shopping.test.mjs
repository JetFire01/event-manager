// «Сгенерировать список»: src/lib/trip-shopping.ts напрямую, без сервера.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { existingPurchases, NeedList, parseAmount, subtractExisting, suggestedItem } from "../src/lib/trip-shopping.ts";

const item = (name, data) => ({ name, data: JSON.stringify(data) });

describe("количество", () => {
  test("кг и л приводятся к г и мл, запятая — дробная часть", () => {
    assert.deepEqual(parseAmount("1,5 кг"), { amount: 1500, unit: "г" });
    assert.deepEqual(parseAmount("500г"), { amount: 500, unit: "г" });
    assert.deepEqual(parseAmount("2 л"), { amount: 2000, unit: "мл" });
    assert.deepEqual(parseAmount("12 шт."), { amount: 12, unit: "шт" });
    assert.deepEqual(parseAmount("3 упак"), { amount: 3, unit: "упак" });
    assert.equal(parseAmount("по вкусу"), null);
    assert.equal(parseAmount("0 г"), null);
  });
});

describe("сложение продуктов", () => {
  test("одинаковые без учёта регистра с одной единицей складываются, блюда не повторяются", () => {
    const list = new NeedList();
    list.add("Рис", "100", ["Плов"], 3, "г");
    list.add("рис", "1 кг", ["плов", "Уха"]);
    list.add("Рис", "2", ["Каша"], 1, "шт");
    list.add("Соль", "по вкусу", ["Плов"]);
    list.add("соль", "по вкусу", ["Уха"]);
    assert.deepEqual(list.list(), [
      { product: "Рис", amount: 1300, text: "", unit: "г", dishes: ["Плов", "Уха"] },
      { product: "Рис", amount: 2, text: "", unit: "шт", dishes: ["Каша"] },
      { product: "Соль", amount: null, text: "по вкусу", unit: "", dishes: ["Плов", "Уха"] },
    ]);
  });

  test("подачи без людей не считаются", () => {
    const list = new NeedList();
    const recipes = new Map([["плов", [{ product: "Рис", quantity: "100", unit: "г" }]]]);
    list.addServings(
      [
        { dish: "Плов", date: "2027-07-06", meal: "dinner", people: 2 },
        { dish: "Плов", date: "2027-07-07", meal: "dinner", people: 0 },
        { dish: "Уха", date: "2027-07-07", meal: "lunch", people: 2 },
      ],
      recipes
    );
    assert.deepEqual(list.list().map((r) => [r.product, r.amount]), [["Рис", 200]]);
  });
});

describe("что уже есть в общем списке", () => {
  const existing = existingPurchases([
    item("рис", { quantity: 0.5, unit: "kg" }),
    item("Рис", { quantity: "200 г" }),
    item("Соль", {}),
    item("Яйца", { quantity: 10, unit: "pcs" }),
  ]);

  test("количества одной единицы складываются", () => {
    assert.deepEqual([...existing.get("рис")], [["г", 700]]);
    assert.deepEqual([...existing.get("соль")], []);
  });

  test("есть меньше — разница; столько же, без количества или в другой единице — уже есть", () => {
    const needs = [
      { product: "Рис", amount: 1000, text: "", unit: "г", dishes: ["Плов"] },
      { product: "Соль", amount: 20, text: "", unit: "г", dishes: ["Плов"] },
      { product: "Яйца", amount: 600, text: "", unit: "г", dishes: ["Омлет"] },
      { product: "Лук", amount: 2, text: "", unit: "шт", dishes: ["Плов"] },
    ];
    const { items, covered } = subtractExisting(needs, existing);
    assert.deepEqual(items, [
      { product: "Рис", amount: 300, text: "", unit: "г", dishes: ["Плов"], have: 700 },
      { product: "Лук", amount: 2, text: "", unit: "шт", dishes: ["Плов"] },
    ]);
    assert.deepEqual(covered, ["Соль", "Яйца"]);
    assert.deepEqual(suggestedItem(items[0]), { name: "Рис", quantity: "300 г", notes: "Плов · в списке уже 700 г" });
    assert.deepEqual(suggestedItem({ product: "Вода", amount: 1500, text: "", unit: "мл", dishes: [] }), {
      name: "Вода",
      quantity: "1,5 л",
      notes: "",
    });
  });
});
