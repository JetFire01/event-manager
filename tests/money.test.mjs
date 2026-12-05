// Расчёт денег: src/lib/money.ts напрямую, без сервера.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { calculateFinances } from "../src/lib/money.ts";

let ids = 0;
const A = "Аня", B = "Боря", V = "Вера";

// Ник совпадает с id, если не сказано другое.
const person = (id, { attending = "yes", nickname = id, answers = {} } = {}) => ({
  id: `p-${id}`,
  userId: id,
  attending,
  user: { id, nickname },
  surveyResponses: Object.entries(answers).map(([blockId, response]) => ({
    blockId,
    response: JSON.stringify(response),
  })),
});
const item = (name, data, claims = []) => ({
  id: `i-${++ids}`,
  name,
  data: JSON.stringify(data),
  claims: claims.map(([claimType, userId]) => ({
    id: `c-${++ids}`,
    claimType,
    user: { id: userId, nickname: userId },
  })),
});
const block = (type, items, config = {}) => ({
  id: type,
  type,
  title: type,
  config: JSON.stringify(config),
  items,
});
const buy = (cost, buyerUserId, name = "Покупка") => item(name, { cost, buyerUserId });
const calc = (people, blocks) =>
  calculateFinances({
    participants: people.map((p) => (typeof p === "string" ? person(p) : p)),
    blocks,
  });

const round = (n) => Math.round(n * 100) / 100;
const sum = (list) => round(list.reduce((s, n) => s + n, 0));
const column = (result, key) =>
  Object.fromEntries(result.participants.map((p) => [p.userId, p[key]]));
const debts = (result) =>
  Object.fromEntries(
    result.participants
      .filter((p) => p.debts.length)
      .map((p) => [p.userId, Object.fromEntries(p.debts.map((d) => [d.to, d.amount]))])
  );

// Всё потраченное кому-то начислено: плюсы и минусы сходятся с точностью до округления.
function assertBalanced(result) {
  const slack = 0.005 * result.participants.length + 1e-9;
  const difference = sum(result.participants.map((p) => p.total));
  assert.ok(Math.abs(difference) <= slack, `плюсы и минусы расходятся на ${difference}`);
}

describe("еда", () => {
  test("делится поровну между всеми, кто идёт", () => {
    const r = calc([A, B, V], [block("food", [buy(90, A)])]);
    assert.deepEqual(column(r, "foodAndGear"), { [A]: 30, [B]: 30, [V]: 30 });
    assert.deepEqual(column(r, "purchases"), { [A]: 90, [B]: 0, [V]: 0 });
    assert.deepEqual(column(r, "total"), { [A]: 60, [B]: -30, [V]: -30 });
    assert.deepEqual(debts(r), { [B]: { [A]: 30 }, [V]: { [A]: 30 } });
    assert.equal(r.totalSpent, 90);
    assert.equal(r.unallocated, 0);
  });

  test("кто не идёт, не платит", () => {
    const r = calc([A, B, person(V, { attending: "no" })], [block("food", [buy(90, A)])]);
    assert.deepEqual(column(r, "total"), { [A]: 45, [B]: -45 });
  });

  test("«еда на день» и свои блоки делятся так же", () => {
    for (const type of ["day_food", "custom"]) {
      const r = calc([A, B], [block(type, [buy(50, B)])]);
      assert.deepEqual(column(r, "total"), { [A]: -25, [B]: 25 }, type);
    }
  });

  test("покупки разных людей складываются", () => {
    const r = calc([A, B], [block("food", [buy(60, A), buy(40, B), buy(20, A)])]);
    assert.deepEqual(column(r, "purchases"), { [A]: 80, [B]: 40 });
    assert.deepEqual(column(r, "total"), { [A]: 20, [B]: -20 });
  });
});

describe("дни", () => {
  const dates = block("date_place", [], { startDate: "2026-12-05", endDate: "2026-12-08" });
  const stays = (id, startDate, endDate) =>
    person(id, { answers: { date_place: { startDate, endDate } } });

  test("еда — по числу дней", () => {
    const r = calc(
      [A, stays(B, "2026-12-05", "2026-12-06"), stays(V, "2026-12-08", "2026-12-08")],
      [dates, block("food", [buy(70, A)])]
    );
    assert.deepEqual(column(r, "foodAndGear"), { [A]: 40, [B]: 20, [V]: 10 });
  });

  test("без ответа или с пустыми датами — все дни", () => {
    const r = calc([A, stays(B, "", "")], [dates, block("food", [buy(80, A)])]);
    assert.deepEqual(column(r, "foodAndGear"), { [A]: 40, [B]: 40 });
  });

  test("указан только приезд — до конца поездки", () => {
    const r = calc([A, stays(B, "2026-12-07", "")], [dates, block("food", [buy(60, A)])]);
    assert.deepEqual(column(r, "foodAndGear"), { [A]: 40, [B]: 20 });
  });

  test("дольше всей поездки — не больше всех дней", () => {
    const r = calc(
      [A, stays(B, "2026-12-01", "2026-12-20")],
      [dates, block("food", [buy(80, A)])]
    );
    assert.deepEqual(column(r, "foodAndGear"), { [A]: 40, [B]: 40 });
  });

  test("поездка через перевод часов и Новый год считается верно", () => {
    for (const [from, mid, to] of [
      ["2026-03-28", "2026-03-29", "2026-03-31"],
      ["2026-10-24", "2026-10-25", "2026-10-27"],
      ["2026-12-30", "2026-12-31", "2027-01-02"],
    ]) {
      const r = calc(
        [A, stays(B, from, mid)],
        [block("date_place", [], { startDate: from, endDate: to }), block("food", [buy(60, A)])]
      );
      assert.deepEqual(column(r, "foodAndGear"), { [A]: 40, [B]: 20 }, from);
    }
  });

  test("снаряжение — поровну, дни не важны", () => {
    const r = calc(
      [A, stays(B, "2026-12-05", "2026-12-05")],
      [dates, block("equipment", [item("Газ", { itemMode: "buy", cost: 30, buyerUserId: A })])]
    );
    assert.deepEqual(column(r, "foodAndGear"), { [A]: 15, [B]: 15 });
  });
});

describe("алкоголь", () => {
  const drinks = (id, preference, types) =>
    person(id, { answers: { alcohol: { preference, types } } });

  test("платят только те, кто это пьёт", () => {
    const r = calc(
      [drinks(A, "all"), drinks(B, "only", ["Вино"]), drinks(V, "none")],
      [block("alcohol", [buy(40, V, "Вино"), buy(30, V, "Пиво")])]
    );
    assert.deepEqual(column(r, "alcohol"), { [A]: 50, [B]: 20, [V]: 0 });
    assert.deepEqual(column(r, "total"), { [A]: -50, [B]: -20, [V]: 70 });
    assertBalanced(r);
  });

  test("не ответивший в опроснике не платит", () => {
    const r = calc([drinks(A, "all"), B], [block("alcohol", [buy(40, A, "Вино")])]);
    assert.deepEqual(column(r, "alcohol"), { [A]: 40, [B]: 0 });
  });

  test("старые ответы по-русски понимаются", () => {
    const r = calc(
      [drinks(A, "Всё"), drinks(B, "Пью только...", ["Пиво"]), drinks(V, "Не пью")],
      [block("alcohol", [buy(40, A, "Вино"), buy(30, A, "Пиво")])]
    );
    assert.deepEqual(column(r, "alcohol"), { [A]: 55, [B]: 15, [V]: 0 });
  });

  // «Пью / Не пью» в «Еде и покупках» пишет тот же ответ; количество, единица и объём на деньги
  // не влияют.
  test("количество и «Пью / Не пью» из раздела делят так же", () => {
    const wine = item("Вино", { cost: 60, buyerUserId: V, quantity: 6, unit: "bottle", volumeL: 0.75, source: "Coop" });
    const beer = item("Пиво", { cost: 30, buyerUserId: V, quantity: 10, unit: "liter" });
    const r = calc(
      [drinks(A, "only", ["Пиво", "Вино"]), drinks(B, "only", []), drinks(V, "only", ["Пиво"])],
      [block("alcohol", [wine, beer])]
    );
    assert.deepEqual(column(r, "alcohol"), { [A]: 75, [B]: 0, [V]: 15 });
    assertBalanced(r);
  });
});

test("пиротехника и плёнка — между теми, кто участвует", () => {
  for (const type of ["pyrotechnics", "film"]) {
    const fund = item("Салют", { cost: 50, buyerUserId: A }, [["opt_in", A], ["opt_in", B]]);
    const r = calc([A, B, V], [block(type, [fund])]);
    assert.deepEqual(column(r, "optInCosts"), { [A]: 25, [B]: 25, [V]: 0 }, type);
    assert.deepEqual(column(r, "total"), { [A]: 25, [B]: -25, [V]: 0 }, type);
  }
});

describe("бензин", () => {
  const car = (data, ...passengers) =>
    item("Машина", { transportType: "car", ...data }, passengers.map((id) => ["book_seat", id]));

  test("водитель не платит — делят пассажиры", () => {
    const r = calc([A, B, V], [block("transport", [car({ fuelCost: 60, fuelBuyerUserId: A }, B, V)])]);
    assert.deepEqual(column(r, "fuel"), { [A]: 0, [B]: 30, [V]: 30 });
    assert.deepEqual(column(r, "total"), { [A]: 60, [B]: -30, [V]: -30 });
  });

  test("водитель платит наравне с пассажирами", () => {
    const data = { fuelCost: 60, fuelBuyerUserId: A, driverPays: true };
    const r = calc([A, B, V], [block("transport", [car(data, B, V)])]);
    assert.deepEqual(column(r, "fuel"), { [A]: 20, [B]: 20, [V]: 20 });
  });

  test("водитель, записанный ещё и пассажиром, платит один раз", () => {
    const data = { fuelCost: 60, fuelBuyerUserId: A, driverPays: true };
    const r = calc([A, B], [block("transport", [car(data, A, B)])]);
    assert.deepEqual(column(r, "fuel"), { [A]: 30, [B]: 30 });
  });

  test("у каждой машины своя цена", () => {
    const r = calc([A, B, V], [
      block("transport", [
        car({ fuelCost: 60, fuelBuyerUserId: A }, B),
        car({ fuelCost: 10, fuelBuyerUserId: A }, V),
      ]),
    ]);
    assert.deepEqual(column(r, "fuel"), { [A]: 0, [B]: 60, [V]: 10 });
  });

  test("общий бензин делится на всех едущих, отдельная машина — сама по себе", () => {
    const shared = { sharedFuel: true, driverPays: true };
    const r = calc([A, B, V, "Гоша"], [
      block("transport", [
        car({ fuelCost: 50, fuelBuyerUserId: A, ...shared }, V),
        car({ fuelCost: 10, fuelBuyerUserId: B, ...shared }, "Гоша"),
        car({ fuelCost: 8, fuelBuyerUserId: A }, B),
      ]),
    ]);
    assert.deepEqual(column(r, "fuel"), { [A]: 15, [B]: 23, [V]: 15, Гоша: 15 });
    assertBalanced(r);
  });

  test("автобус и поезд бензином не считаются", () => {
    const bus = item("Автобус", { transportType: "other", fuelCost: 60 }, [["book_seat", B]]);
    assert.deepEqual(column(calc([A, B], [block("transport", [bus])]), "fuel"), { [A]: 0, [B]: 0 });
  });
});

describe("покупатель", () => {
  const renamed = (id, nickname) => person(id, { nickname });

  test("находится по id и после смены ника", () => {
    const cheese = item("Сыр", { cost: 40, buyerUserId: "1", buyerName: "Старый ник" });
    const r = calc([renamed("1", "Новый ник"), renamed("2", B)], [block("food", [cheese])]);
    assert.deepEqual(column(r, "total"), { 1: 20, 2: -20 });
    assert.deepEqual(debts(r), { 2: { "Новый ник": 20 } });
  });

  test("тёзке чужая покупка не достаётся", () => {
    const cheese = item("Сыр", { cost: 40, buyerUserId: "2", buyerName: A });
    const r = calc([renamed("1", A), renamed("2", A)], [block("food", [cheese])]);
    assert.deepEqual(column(r, "purchases"), { 1: 0, 2: 40 });
  });

  test("в старых записях без id — по нику", () => {
    const cheese = item("Сыр", { cost: 40, buyerName: B });
    assert.deepEqual(column(calc([A, B], [block("food", [cheese])]), "purchases"), { [A]: 0, [B]: 40 });
  });
});

describe("кто кому должен", () => {
  test("долг делится между теми, кому должны, пропорционально", () => {
    const r = calc([A, B, V], [block("food", [buy(90, A), buy(60, B)])]);
    assert.deepEqual(column(r, "total"), { [A]: 40, [B]: 10, [V]: -50 });
    assert.deepEqual(debts(r), { [V]: { [A]: 40, [B]: 10 } });
  });

  test("все в расчёте — долгов нет", () => {
    const r = calc([A, B], [block("food", [buy(50, A), buy(50, B)])]);
    assert.deepEqual(column(r, "total"), { [A]: 0, [B]: 0 });
    assert.deepEqual(debts(r), {});
  });

  test("копейки: ошибка не больше округления", () => {
    const r = calc([A, B, V], [block("food", [buy(100, A)])]);
    assert.deepEqual(column(r, "total"), { [A]: 66.67, [B]: -33.33, [V]: -33.33 });
    assertBalanced(r);
  });
});

describe("крайние случаи", () => {
  test("никто не идёт", () => {
    assert.deepEqual(calc([person(A, { attending: "no" })], [block("food", [buy(90, A)])]), {
      participants: [],
      totalSpent: 0,
      unallocated: 0,
    });
  });

  test("ещё ничего не купили", () => {
    const r = calc([A, B], []);
    assert.deepEqual(column(r, "total"), { [A]: 0, [B]: 0 });
    assert.deepEqual(debts(r), {});
  });

  test("идёт один человек — сам себе не должен", () => {
    const r = calc([A], [block("food", [buy(90, A)])]);
    assert.deepEqual(column(r, "total"), { [A]: 0 });
    assert.deepEqual(debts(r), {});
  });

  test("испорченная запись и позиция без цены ничего не ломают", () => {
    const broken = { ...item("?", {}), data: "{испорчено" };
    const r = calc([A, B], [block("food", [broken, item("Соль", {}), buy(40, A)])]);
    assert.deepEqual(column(r, "total"), { [A]: 20, [B]: -20 });
  });
});

test("поход целиком сходится с ручным расчётом", () => {
  const answers = (alcohol, dates) => ({ answers: { alcohol, ...(dates && { date_place: dates }) } });
  const half = { startDate: "2026-12-05", endDate: "2026-12-05" }; // один день из двух
  const r = calc(
    [
      person(A, answers({ preference: "all" })),
      person(B, answers({ preference: "only", types: ["Вино"] }, half)),
      person(V, answers({ preference: "none" })),
    ],
    [
      block("date_place", [], { startDate: "2026-12-05", endDate: "2026-12-06" }),
      block("food", [buy(100, A)]), //                                    А 40, Б 20, В 40
      block("equipment", [item("Газ", { itemMode: "buy", cost: 30, buyerUserId: B })]), // по 10
      block("alcohol", [buy(24, V, "Вино"), buy(16, V, "Виски")]), //     А 12 + 16, Б 12
      block("film", [item("Плёнка", { cost: 20, buyerUserId: A }, [["opt_in", A], ["opt_in", V]])]),
      block("transport", [
        item(
          "Машина",
          { transportType: "car", fuelCost: 45, fuelBuyerUserId: V, driverPays: true },
          [["book_seat", A], ["book_seat", B]]
        ),
      ]),
    ]
  );
  assert.deepEqual(column(r, "purchases"), { [A]: 120, [B]: 30, [V]: 85 });
  assert.deepEqual(column(r, "foodAndGear"), { [A]: 50, [B]: 30, [V]: 50 });
  assert.deepEqual(column(r, "alcohol"), { [A]: 28, [B]: 12, [V]: 0 });
  assert.deepEqual(column(r, "optInCosts"), { [A]: 10, [B]: 0, [V]: 10 });
  assert.deepEqual(column(r, "fuel"), { [A]: 15, [B]: 15, [V]: 15 });
  assert.deepEqual(column(r, "total"), { [A]: 17, [B]: -27, [V]: 10 });
  assert.deepEqual(debts(r), { [B]: { [A]: 17, [V]: 10 } });
  assert.equal(r.totalSpent, 235);
  assert.equal(r.unallocated, 0);
});

test("случайные поездки: ничего не теряется и не берётся из воздуха", () => {
  // Генератор с постоянным зерном: прогон всегда одинаковый.
  let seed = 20261129;
  const random = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const day = (n) => `2026-12-${String(10 + n).padStart(2, "0")}`;

  for (let trip = 0; trip < 500; trip++) {
    const names = Array.from({ length: 2 + random(10) }, (_, i) => `u${i}`);
    const someone = () => names[random(names.length)];
    const price = () => (1 + random(20000)) / 100;
    const some = () => [...new Set([someone(), someone(), someone()])];
    const length = 1 + random(6);
    const people = names.map((id) => {
      const from = random(length);
      return person(id, {
        answers: {
          date_place: { startDate: day(from), endDate: day(from + random(length - from)) },
          alcohol: { preference: id === "u0" ? "all" : ["all", "none", "only"][random(3)], types: ["Вино"] },
        },
      });
    });
    const r = calc(people, [
      block("date_place", [], { startDate: day(0), endDate: day(length - 1) }),
      block("food", Array.from({ length: random(8) }, () => buy(price(), someone()))),
      block("equipment", [item("Газ", { itemMode: "buy", cost: price(), buyerUserId: someone() })]),
      block("alcohol", [buy(price(), someone(), "Вино"), buy(price(), someone(), "Виски")]),
      block("pyrotechnics", [
        item("Салют", { cost: price(), buyerUserId: someone() }, some().map((id) => ["opt_in", id])),
      ]),
      block(
        "transport",
        [random(2) === 1, random(2) === 1].map((sharedFuel) =>
          item(
            "Машина",
            {
              transportType: "car",
              fuelCost: price(),
              fuelBuyerUserId: someone(),
              driverPays: random(2) === 1,
              sharedFuel,
            },
            some().map((id) => ["book_seat", id])
          )
        )
      ),
    ]);

    assertBalanced(r);
    for (const p of r.participants) {
      for (const key of ["foodAndGear", "alcohol", "optInCosts", "fuel", "purchases"]) {
        assert.ok(Number.isFinite(p[key]) && p[key] >= 0, `${key} у ${p.userId}: ${p[key]}`);
      }
      // Сумма переводов равна долгу: расходится только на округление каждого перевода.
      const paid = sum(p.debts.map((d) => d.amount));
      assert.ok(
        Math.abs(paid - Math.max(0, -p.total)) <= 0.005 * p.debts.length + 0.005,
        `${p.userId} должен ${-p.total}, переводит ${paid}`
      );
    }
  }
});

// Здесь расчёт теряет деньги, и пока мы с этим живём. Когда случай исправят, его тест
// упадёт: тогда его надо перенести выше, заменив assertLosesMoney на assertBalanced.
describe("известные проблемы: деньги теряются", () => {
  function assertLosesMoney(result) {
    assert.throws(() => assertBalanced(result), "похоже, этот случай исправлен — обнови тест");
  }

  test("покупка без покупателя", () => {
    assertLosesMoney(calc([A, B], [block("food", [buy(100, A), buy(50)])]));
  });

  test("покупатель передумал и не идёт", () => {
    const r = calc([A, B, person(V, { attending: "no" })], [block("food", [buy(90, V)])]);
    assertLosesMoney(r);
  });

  test("алкоголь, который никто не пьёт", () => {
    assertLosesMoney(calc([A, B], [block("alcohol", [buy(40, A, "Вино")])]));
  });

  test("цена у снаряжения, которое не покупают", () => {
    const pot = item("Котёл", { itemMode: "bring", cost: 30, buyerUserId: A });
    assertLosesMoney(calc([A, B], [block("equipment", [pot])]));
  });

  test("складчина, в которой никто не участвует", () => {
    assertLosesMoney(calc([A, B], [block("pyrotechnics", [buy(40, A)])]));
  });

  test("участник складчины передумал и не идёт", () => {
    const fund = item("Салют", { cost: 40, buyerUserId: A }, [["opt_in", A], ["opt_in", V]]);
    assertLosesMoney(calc([A, B, person(V, { attending: "no" })], [block("film", [fund])]));
  });

  test("пассажир передумал и не идёт", () => {
    const car = item(
      "Машина",
      { transportType: "car", fuelCost: 60, fuelBuyerUserId: A },
      [["book_seat", B], ["book_seat", V]]
    );
    assertLosesMoney(calc([A, B, person(V, { attending: "no" })], [block("transport", [car])]));
  });

  test("машина без пассажиров", () => {
    const car = item("Машина", { transportType: "car", fuelCost: 60, fuelBuyerUserId: A });
    assertLosesMoney(calc([A, B], [block("transport", [car])]));
  });

  test("потерянные деньги попадают в unallocated", () => {
    assert.equal(calc([A, B], [block("food", [buy(100, A), buy(50)])]).unallocated, -50);
    assert.equal(calc([A, B], [block("alcohol", [buy(40, A, "Вино")])]).unallocated, 40);
  });
});
