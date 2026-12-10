// Раздел «Транспорт»: src/lib/transport.ts и src/lib/seats.ts напрямую, без сервера.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildTransport } from "../src/lib/transport.ts";
import { legOf, legsOverlap } from "../src/lib/seats.ts";

let ids = 0;
const person = (id, nickname, { attending = "yes", answers = {} } = {}) => ({
  id: `p-${id}`,
  userId: id,
  attending,
  user: { id, nickname },
  surveyResponses: Object.entries(answers).map(([blockId, response]) => ({ blockId, response: JSON.stringify(response) })),
});
const leg = (name, data, riders = []) => ({
  id: `i-${++ids}`,
  name,
  data: JSON.stringify({ transportType: "car", ...data }),
  claims: riders.map((p) => ({ id: `c-${++ids}`, claimType: "book_seat", user: p.user })),
});
const block = (type, items = [], config = {}) => ({ id: type, type, title: type, config: JSON.stringify(config), items });
const DATES = block("date_place", [], { startDate: "2027-07-01", endDate: "2027-07-31" });

const anna = person("a", "Аня");
const gosha = person("g", "Гоша");
const vasya = person("v", "Вася");

describe("в одно время — один транспорт", () => {
  const at = (date, time, arrivalDate, arrivalTime) => legOf({ departureDate: date, startTime: time, arrivalDate, arrivalTime });

  test("пересечения по времени", () => {
    // Поезд 8:00–12:00 и машина в 10:00 — одновременно; автобус после прибытия — нет.
    assert.equal(legsOverlap(at("2027-07-01", "08:00", "", "12:00"), at("2027-07-01", "10:00")), true);
    assert.equal(legsOverlap(at("2027-07-01", "08:00", "", "12:00"), at("2027-07-01", "13:00")), false);
    // Прибытие ровно в момент выезда следующего — пересадка, не пересечение.
    assert.equal(legsOverlap(at("2027-07-01", "08:00", "", "12:00"), at("2027-07-01", "12:00")), false);
    // Ночной поезд до следующего утра.
    assert.equal(legsOverlap(at("2027-07-01", "22:00", "2027-07-02", "07:00"), at("2027-07-02", "06:00")), true);
    // Без времени — весь день; в разные дни — нет.
    assert.equal(legsOverlap(at("2027-07-01"), at("2027-07-01", "19:00")), true);
    assert.equal(legsOverlap(at("2027-07-01"), at("2027-07-02")), false);
    // Одно и то же время выезда — одновременно.
    assert.equal(legsOverlap(at("2027-07-01", "09:00"), at("2027-07-01", "09:00")), true);
    // Без даты — пересекается со всем.
    assert.equal(legsOverlap(at(""), at("2027-07-05", "10:00")), true);
  });
});

describe("«Без места»", () => {
  test("лес на неделю: проверяются день приезда и день отъезда", () => {
    const event = {
      participants: [anna, gosha, vasya, person("l", "Лёша", { attending: "no" })],
      blocks: [
        DATES,
        block("transport", [
          leg("Туда", { departureDate: "2027-07-01" }, [anna, gosha]),
          // Обратно уезжают накануне последнего дня «Дат» — это не нехватка мест 31 июля.
          leg("Обратно", { departureDate: "2027-07-30" }, [anna]),
        ]),
      ],
    };
    const view = buildTransport(event, "");
    assert.deepEqual(view.withoutSeat, [
      { date: "2027-07-01", names: ["Вася"] },
      { date: "2027-07-30", names: ["Гоша", "Вася"] },
    ]);
    assert.deepEqual(view.days.map((d) => [d.date, d.legs.map((v) => v.name)]), [
      ["2027-07-01", ["Туда"]],
      ["2027-07-30", ["Обратно"]],
    ]);
    // Фильтр по дню выезда.
    assert.deepEqual(buildTransport(event, "2027-07-30").withoutSeat, [{ date: "2027-07-30", names: ["Гоша", "Вася"] }]);
  });

  test("свои даты: кто приезжает позже, проверяется со своего первого дня переезда", () => {
    const dates = block("date_place", [], { startDate: "2027-07-01", endDate: "2027-07-10" });
    const late = person("k", "Катя", { answers: { date_place: { startDate: "2027-07-05" } } });
    const event = {
      participants: [anna, late],
      blocks: [
        dates,
        block("transport", [
          leg("Туда", { departureDate: "2027-07-01" }, [anna]),
          leg("Катя едет", { departureDate: "2027-07-05", transportType: "bus" }, [late]),
          leg("Обратно", { departureDate: "2027-07-10" }, [anna, late]),
        ]),
      ],
    };
    assert.deepEqual(buildTransport(event, "").withoutSeat, []);
  });

  test("ночной переезд: в пути с дня выезда по день прибытия", () => {
    const event = {
      participants: [anna],
      blocks: [
        block("date_place", [], { startDate: "2027-07-01", endDate: "2027-07-02" }),
        block("transport", [
          leg("Ночной поезд", { departureDate: "2027-07-01", startTime: "22:00", arrivalDate: "2027-07-02", arrivalTime: "07:00" }, [anna]),
          leg("Автобус", { departureDate: "2027-07-02", startTime: "09:00" }),
        ]),
      ],
    };
    assert.deepEqual(buildTransport(event, "").withoutSeat, []);
  });

  test("переездов в дни «Дат» нет — без места все, кто никуда не записан; «своим ходом» — отдельно", () => {
    const self = person("s", "Сам", { answers: { transport: { mode: "self" } } });
    const event = {
      participants: [anna, gosha, self],
      blocks: [DATES, block("transport", [leg("Где-то", {}, [anna])])],
    };
    const view = buildTransport(event, "");
    assert.deepEqual(view.withoutSeat, [{ date: "", names: ["Гоша"] }]);
    assert.deepEqual(view.ownWay, ["Сам"]);
    assert.deepEqual(view.days.map((d) => d.date), [""]);
  });
});
