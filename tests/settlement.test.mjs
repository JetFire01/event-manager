// Раздел «Деньги»: src/lib/settlement.ts и src/lib/expenses.ts напрямую, без сервера.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { settle } from "../src/lib/settlement.ts";
import { expenses } from "../src/lib/expenses.ts";

let ids = 0;
const person = (id, nickname, attending = "yes") => ({
  id: `p-${id}`,
  userId: id,
  attending,
  user: { id, nickname },
  surveyResponses: [],
});
const item = (name, data, claims = []) => ({
  id: `i-${++ids}`,
  name,
  data: JSON.stringify(data),
  claims: claims.map(([claimType, user]) => ({ id: `c-${++ids}`, claimType, user: user.user })),
});
const block = (type, items) => ({ id: type, type, title: type, config: "{}", items });

const gosha = person("g", "Гоша");
const owner = person("o", "Owner");
const anna = person("a", "Аня");
const lesha = person("l", "Лёша", "no");

// Еда 30 (Гоша) на троих, плёнка 20 (Owner) на Гошу и Аню:
// Гоша +10, Owner +10, Аня −20.
function trip() {
  return {
    participants: [gosha, owner, anna, lesha],
    blocks: [
      block("food", [item("Гречка", { cost: 30, buyerUserId: "g" })]),
      block("film", [item("Плёнка", { cost: 20, buyerUserId: "o" }, [["opt_in", gosha], ["opt_in", anna]])]),
    ],
  };
}
const rows = (list) => list.map((r) => [r.fromUserId, r.toUserId, r.amount]);

describe("переводы", () => {
  test("без отметок — план как в money.ts", () => {
    const plan = settle(trip());
    assert.equal(plan.totalSpent, 50);
    assert.equal(plan.unallocated, 0);
    assert.deepEqual(rows(plan.pending), [["a", "g", 10], ["a", "o", 10]]);
    assert.deepEqual(plan.done, []);
    assert.deepEqual(
      plan.people.map((p) => [p.userId, p.paid, p.share, p.balance, p.remaining]),
      [["g", 30, 20, 10, 10], ["o", 20, 10, 10, 10], ["a", 0, 20, -20, -20]]
    );
  });

  test("отмеченный перевод гасит свою строку, остальные не меняются", () => {
    const plan = settle(trip(), [{ id: "t1", fromUserId: "a", toUserId: "g", amount: 10 }]);
    assert.deepEqual(rows(plan.pending), [["a", "o", 10]]);
    assert.deepEqual(rows(plan.done), [["a", "g", 10]]);
    assert.equal(plan.done[0].transferId, "t1");
    const remaining = Object.fromEntries(plan.people.map((p) => [p.userId, p.remaining]));
    assert.deepEqual(remaining, { g: 0, o: 10, a: -10 });
  });

  test("частичный перевод оставляет остаток", () => {
    const plan = settle(trip(), [{ id: "t1", fromUserId: "a", toUserId: "o", amount: 4 }]);
    assert.deepEqual(rows(plan.pending), [["a", "g", 10], ["a", "o", 6]]);
  });

  test("перевели не по плану — остаток пересчитывается по балансам", () => {
    // Аня отдала всё Гоше: теперь Гоша должен Owner 10.
    const plan = settle(trip(), [{ id: "t1", fromUserId: "a", toUserId: "g", amount: 20 }]);
    assert.deepEqual(rows(plan.pending), [["g", "o", 10]]);
    const remaining = Object.fromEntries(plan.people.map((p) => [p.userId, p.remaining]));
    assert.deepEqual(remaining, { g: -10, o: 10, a: 0 });
  });
});

describe("покупки для активностей", () => {
  test("цена делится на записавшихся, кто едет", () => {
    const event = trip();
    event.blocks.push(
      block("activities", [
        // 100 платил Owner, идут Гоша, Аня и не едущий Лёша: делим на двоих.
        item("Рафтинг", { cost: 100, buyerUserId: "o" }, [["opt_in", gosha], ["opt_in", anna], ["opt_in", lesha]]),
        // 10 на троих — копейки не теряются.
        item("Музей", { cost: 10, buyerUserId: "g" }, [["opt_in", gosha], ["opt_in", owner], ["opt_in", anna]]),
        item("Прогулка", {}, [["opt_in", gosha]]),
      ])
    );
    const plan = settle(event);
    const by = Object.fromEntries(plan.people.map((p) => [p.userId, [p.paid, p.share, p.balance]]));
    // Гоша: 30+10 потратил, доля 10+10+50+3.34; Owner: 20+100, 10+3.33; Аня: 0, 20+50+3.33.
    assert.deepEqual(by, {
      g: [40, 73.34, -33.34],
      o: [120, 13.33, 106.67],
      a: [0, 73.33, -73.33],
    });
    assert.equal(plan.unallocated, 0);
    assert.equal(plan.totalSpent, 160);
  });

  test("никто не записался — расход не распределён", () => {
    const event = trip();
    event.blocks.push(block("activities", [item("Рафтинг", { cost: 100, buyerUserId: "o" })]));
    assert.equal(settle(event).unallocated, 100);
  });
});

describe("бензин", () => {
  const people = ["Я", "Петя", "Ваня", "Женя", "Вика", "Катя", "Таня"].map((name) => person(name, name));
  const [me, petya, vanya, zhenya, vika, katya, tanya] = people;
  const car = (data, claims) => item("Toyota Hilux", { transportType: "car", fuelBuyerUserId: "Я", ...data }, claims);
  const balances = (plan) => Object.fromEntries(plan.people.map((p) => [p.userId, p.balance]));

  test("туда-обратно: половина на едущих туда, половина — на едущих обратно, водитель в обе стороны", () => {
    const event = {
      participants: people,
      blocks: [
        block("transport", [
          car({ direction: "both", fuelCost: 4000 }, [
            ["book_seat", petya],
            ["book_seat", vanya],
            ["book_seat", zhenya],
            ["book_seat_back", vika],
            ["book_seat_back", katya],
            ["book_seat_back", tanya],
          ]),
        ]),
      ],
    };
    const plan = settle(event);
    // 2000 туда на четверых и 2000 обратно на четверых: водителю 500 + 500.
    assert.deepEqual(balances(plan), { Я: 3000, Петя: -500, Ваня: -500, Женя: -500, Вика: -500, Катя: -500, Таня: -500 });
    assert.equal(plan.unallocated, 0);
    const [fuel] = expenses(event);
    assert.deepEqual([fuel.split, fuel.count, fuel.countBack, fuel.payer], ["roundTrip", 4, 4, "Я"]);
  });

  test("в одну сторону: на всех едущих вместе с водителем, старые отметки не влияют", () => {
    for (const old of [{}, { sharedFuel: true }, { driverPays: false }, { driverPays: true, sharedFuel: true }]) {
      const event = {
        participants: [me, petya, vanya],
        blocks: [block("transport", [car({ fuelCost: 60, ...old }, [["book_seat", petya], ["book_seat", vanya]])])],
      };
      assert.deepEqual(balances(settle(event)), { Я: 40, Петя: -20, Ваня: -20 }, JSON.stringify(old));
      const [fuel] = expenses(event);
      assert.deepEqual([fuel.split, fuel.count, fuel.countBack], ["car", 3, undefined]);
    }
  });

  test("копейки не теряются; не едущие и чужие заявки не считаются", () => {
    const notGoing = person("Лёша", "Лёша", "no");
    const event = {
      participants: [me, petya, notGoing],
      blocks: [
        block("transport", [
          // 100,01: туда 50,01 на водителя и Петю, обратно 50 — только водителю
          // (Лёша не едет; запись «обратно» у машины в одну сторону не считается).
          // Водитель: заплатил 110,01, доля 25,01 + 50 + 10.
          car({ direction: "both", fuelCost: 100.01 }, [["book_seat", petya], ["book_seat_back", notGoing]]),
          car({ direction: "there", fuelCost: 10 }, [["book_seat_back", petya]]),
        ]),
      ],
    };
    const plan = settle(event);
    assert.deepEqual(balances(plan), { Я: 25, Петя: -25 });
    assert.equal(plan.unallocated, 0);
  });

  test("никто не едет и водитель не указан — бензин не распределён", () => {
    const event = {
      participants: [me, petya],
      blocks: [block("transport", [car({ direction: "both", fuelCost: 80, fuelBuyerUserId: undefined }, [["book_seat", petya]])])],
    };
    const plan = settle(event);
    // Туда 40 платит Петя, обратно никого; заплатившего нет — минус 40.
    assert.deepEqual(balances(plan), { Я: 0, Петя: -40 });
    assert.equal(plan.unallocated, -40);
  });
});

describe("список расходов", () => {
  test("на кого делится каждый расход", () => {
    const event = trip();
    event.blocks.push(
      block("equipment", [
        item("Тент", { itemMode: "buy", cost: 12 }),
        item("Горелка", { itemMode: "bring", cost: 5, buyerUserId: "l" }),
      ]),
      block("transport", [
        item("Шкода", { transportType: "car", fuelCost: 60, fuelBuyerUserId: "o", driverPays: true }, [
          ["book_seat", gosha],
          ["book_seat", anna],
        ]),
      ]),
      block("activities", [item("Рафтинг", { cost: 40, buyerUserId: "a" }, [["opt_in", anna], ["opt_in", lesha]])])
    );
    assert.deepEqual(
      expenses(event).map((e) => [e.name, e.amount, e.payer, e.split, e.count]),
      [
        ["Шкода", 60, "Owner", "car", 3],
        ["Рафтинг", 40, "Аня", "optIn", 1],
        ["Гречка", 30, "Гоша", "byDays", 3],
        ["Плёнка", 20, "Owner", "optIn", 2],
        ["Тент", 12, "", "all", 3],
        ["Горелка", 5, "", "none", 0],
      ]
    );
    // Тент без плательщика и горелка не на кого — расчёт это видит.
    assert.notEqual(settle(event).unallocated, 0);
  });
});
