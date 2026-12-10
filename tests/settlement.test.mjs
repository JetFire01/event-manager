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

describe("копейки", () => {
  test("еда 10 на троих: балансы сходятся, «Не сходится» не появляется", () => {
    const event = { participants: [gosha, owner, anna], blocks: [block("food", [item("Гречка", { cost: 10, buyerUserId: "g" })])] };
    const plan = settle(event);
    // 3,33(3) каждому: лишняя копейка — первому из равных.
    assert.deepEqual(plan.people.map((p) => p.balance), [6.67, -3.33, -3.34]);
    assert.equal(plan.unallocated, 0);
    assert.deepEqual(plan.people.map((p) => [p.paid, p.share]), [[10, 3.33], [0, 3.33], [0, 3.34]]);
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

describe("цена переезда", () => {
  const people = ["Я", "Петя", "Ваня", "Женя", "Вика", "Катя", "Таня"].map((name) => person(name, name));
  const [me, petya, vanya, zhenya, vika, katya, tanya] = people;
  const leg = (data, riders) => item("Toyota Hilux", { transportType: "car", buyerUserId: "Я", ...data }, riders.map((p) => ["book_seat", p]));
  const balances = (plan) => Object.fromEntries(plan.people.map((p) => [p.userId, p.balance]));
  const shares = (event) => expenses(event).map((e) => [e.split, e.count]);

  test("туда и обратно — два переезда: каждая цена делится на своих едущих", () => {
    const event = {
      participants: people,
      blocks: [
        block("transport", [
          leg({ cost: 2000 }, [me, petya, vanya, zhenya]),
          leg({ cost: 2000 }, [me, vika, katya, tanya]),
        ]),
      ],
    };
    const plan = settle(event);
    // 2000 туда на четверых и 2000 обратно на четверых: заплативший тоже едет, его доля 500 + 500.
    assert.deepEqual(balances(plan), { Я: 3000, Петя: -500, Ваня: -500, Женя: -500, Вика: -500, Катя: -500, Таня: -500 });
    assert.equal(plan.unallocated, 0);
    assert.deepEqual(shares(event), [["optIn", 4], ["optIn", 4]]);
  });

  test("старые поля бензина и отметки не влияют", () => {
    for (const old of [{}, { sharedFuel: true }, { driverPays: false }, { fuelCost: 90, fuelBuyerUserId: "Петя" }]) {
      const event = {
        participants: [me, petya, vanya],
        blocks: [block("transport", [leg({ cost: 60, ...old }, [me, petya, vanya])])],
      };
      assert.deepEqual(balances(settle(event)), { Я: 40, Петя: -20, Ваня: -20 }, JSON.stringify(old));
      assert.deepEqual(shares(event), [["optIn", 3]]);
    }
    // Бензин без цены — не расход (миграция 20261210100000_transport_legs перенесла его в цену).
    const legacy = { participants: [me, petya], blocks: [block("transport", [leg({ fuelCost: 60 }, [me, petya])])] };
    assert.deepEqual(balances(settle(legacy)), { Я: 0, Петя: 0 });
  });

  test("копейки не теряются; не едущие не считаются", () => {
    const notGoing = person("Лёша", "Лёша", "no");
    const event = {
      participants: [me, petya, notGoing],
      blocks: [
        block("transport", [
          // 50,01 на меня и Петю (копейка — мне, я записан первым), 50 — только мне (Лёша не едет),
          // 10 — только мне. Заплатил 110,01, доля 25,01 + 50 + 10.
          leg({ cost: 50.01 }, [me, petya]),
          leg({ cost: 50 }, [me, notGoing]),
          leg({ cost: 10 }, [me]),
        ]),
      ],
    };
    const plan = settle(event);
    assert.deepEqual(balances(plan), { Я: 25, Петя: -25 });
    assert.equal(plan.unallocated, 0);
  });

  test("кто заплатил, но не едет, доли не платит; никто не едет — не распределено", () => {
    const event = {
      participants: [me, petya, vanya],
      blocks: [block("transport", [leg({ cost: 60 }, [petya, vanya]), leg({ cost: 10 }, [petya]), leg({ cost: 10 }, [])])],
    };
    const plan = settle(event);
    assert.deepEqual(balances(plan), { Я: 80, Петя: -40, Ваня: -30 });
    assert.equal(plan.unallocated, 10);
    assert.deepEqual(shares(event), [["optIn", 2], ["optIn", 1], ["optIn", 0]]);
  });

  test("кто заплатил, не указано — цена в расчёт не входит", () => {
    const event = {
      participants: [me, petya],
      blocks: [block("transport", [leg({ cost: 80, buyerUserId: undefined }, [petya])])],
    };
    const plan = settle(event);
    assert.deepEqual(balances(plan), { Я: 0, Петя: 0 });
    assert.equal(plan.unallocated, 0);
    assert.equal(plan.totalSpent, 0);
    const [ride] = expenses(event);
    assert.deepEqual([ride.amount, ride.payer, ride.split, ride.count], [80, "", "none", 0]);
  });

  test("цена округляется один раз, в копейках: балансы сходятся до копейки", () => {
    // 100,01 на троих по порядку записи: Петя 33,34, Ваня 33,34, Я 33,33; еда 0,03 — по 0,01.
    const event = {
      participants: [me, petya, vanya],
      blocks: [
        block("transport", [leg({ cost: 100.01 }, [petya, vanya, me])]),
        block("food", [item("Гречка", { cost: 0.03, buyerUserId: "Петя" })]),
      ],
    };
    const plan = settle(event);
    assert.deepEqual(balances(plan), { Я: 66.67, Петя: -33.32, Ваня: -33.35 });
    assert.equal(plan.unallocated, 0);
    assert.equal(plan.totalSpent, 100.04);
    const mine = plan.people.find((p) => p.userId === "Я");
    assert.deepEqual([mine.paid, mine.share], [100.01, 33.34]);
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
        item("Шкода", { transportType: "car", cost: 60, buyerUserId: "o" }, [
          ["book_seat", owner],
          ["book_seat", gosha],
          ["book_seat", anna],
        ]),
      ]),
      block("activities", [item("Рафтинг", { cost: 40, buyerUserId: "a" }, [["opt_in", anna], ["opt_in", lesha]])])
    );
    assert.deepEqual(
      expenses(event).map((e) => [e.name, e.amount, e.payer, e.split, e.count]),
      [
        ["Шкода", 60, "Owner", "optIn", 3],
        ["Рафтинг", 40, "Аня", "optIn", 1],
        ["Гречка", 30, "Гоша", "byDays", 3],
        ["Плёнка", 20, "Owner", "optIn", 2],
        ["Тент", 12, "", "none", 0],
        ["Горелка", 5, "", "none", 0],
      ]
    );
    // Тент без плательщика в расчёт не входит; горелку платил не едущий Лёша, её не покупают.
    assert.equal(settle(event).unallocated, 0);
  });

  test("цена ночлега делится поровну на живущих, кто едет", () => {
    const event = trip();
    event.blocks.push(
      block("tent", [
        item("Ibis", { kind: "hotel", cost: 100, buyerUserId: "a" }, [
          ["book_spot", gosha],
          ["book_spot", owner],
          ["book_spot", lesha],
        ]),
        item("Шатёр", { cost: 30, buyerUserId: "o" }),
        item("Хостел", { cost: 25 }, [["book_spot", anna]]),
      ])
    );
    const plan = settle(event);
    // Ibis: Аня +100, Гоша и Owner по −50 (Лёша не едет). Шатёр — никто не живёт: висит.
    // Хостел без плательщика в расчёт не входит.
    const by = Object.fromEntries(plan.people.map((p) => [p.userId, p.balance]));
    assert.deepEqual(by, { g: -40, o: -10, a: 80 });
    assert.equal(plan.unallocated, 30);
    const split = Object.fromEntries(expenses(event).map((e) => [e.name, [e.payer, e.split, e.count]]));
    assert.deepEqual(split["Ibis"], ["Аня", "optIn", 2]);
    assert.deepEqual(split["Шатёр"], ["Owner", "optIn", 0]);
    assert.deepEqual(split["Хостел"], ["", "none", 0]);
  });

  test("покупка без плательщика никому не начисляется и не путает «не распределено»", () => {
    const event = trip();
    event.blocks.push(
      block("food", [item("Помидоры", { cost: 15 }), item("Огурцы", { cost: 12, buyerUserId: "" })]),
      block("alcohol", [item("Вино", { cost: 40 })]),
      block("activities", [
        item("Баня", { cost: 300, buyerUserId: "o" }),
        item("Каток", { cost: 90 }, [["opt_in", gosha], ["opt_in", anna]]),
      ])
    );
    const plan = settle(event);
    // Остаётся только баня, на которую никто не записался.
    assert.equal(plan.unallocated, 300);
    assert.equal(plan.totalSpent, 350);
    const by = Object.fromEntries(plan.people.map((p) => [p.userId, p.balance]));
    assert.deepEqual(by, { g: 10, o: 310, a: -20 });
    const split = Object.fromEntries(expenses(event).map((e) => [e.name, [e.payer, e.split, e.count]]));
    assert.deepEqual(split["Помидоры"], ["", "none", 0]);
    assert.deepEqual(split["Огурцы"], ["", "none", 0]);
    assert.deepEqual(split["Вино"], ["", "none", 0]);
    assert.deepEqual(split["Каток"], ["", "none", 0]);
    assert.deepEqual(split["Баня"], ["Owner", "optIn", 0]);
  });
});
