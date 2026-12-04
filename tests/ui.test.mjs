import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { createBrowser } from "./browser.mjs";
import { addBlock, addItem, createApp, createEvent, people, sleep, waitFor } from "./helpers.mjs";

const app = await createApp();
const withScreen = await createBrowser(app);
let owner, anna, gosha, ownerId;

before(async () => {
  await app.start();
  owner = await app.login(people.owner);
  anna = await app.login(people.anna);
  gosha = await app.login(people.gosha);
  ownerId = (await owner.me()).userId;
});

const DATES = { startDate: "2026-12-05", endDate: "2026-12-08" };

// Тусовка владельца, в которой уже есть Гоша.
async function trip(title) {
  const event = await createEvent(owner, { title });
  assert.equal((await gosha.post("/api/events/join", { code: event.code })).status, 201);
  return { ...event, page: `/event/${event.id}` };
}

describe("вход", () => {
  test("через Telegram и выход", () =>
    withScreen({}, async (s) => {
      await s.open();
      const link = s.control("Войти через Telegram");
      await s.page.waitForSelector(link);
      const token = new URL(await s.page.$eval(link, (a) => a.href)).searchParams.get("start");
      assert.ok(token);
      await s.press("Войти через Telegram");
      await s.page.bringToFront();
      await s.waitForText("Ждём подтверждения в Telegram…");
      await app.confirmInBot(token, people.boris);
      await s.waitForText("Борис", "Пока нет ни одного ивента");

      await s.page.reload();
      await s.waitForText("Борис");
      await s.press("Выйти");
      await s.waitForText("Войти через Telegram");
      await s.page.reload();
      await s.waitForText("Войти через Telegram");
    }));

  test("сбой сервера не показывает экран входа и проходит сам", () =>
    withScreen({ client: owner }, async (s) => {
      s.allowServerErrors = true;
      let failures = 2;
      await s.page.setRequestInterception(true);
      s.page.on("request", (r) =>
        r.url().endsWith("/api/auth/me") && failures-- > 0
          ? r.respond({ status: 500, body: "сбой" })
          : r.continue()
      );
      await s.open();
      await s.waitForText("Сервер не отвечает");
      assert.ok(!(await s.sees("Войти через Telegram")));
      await s.waitForText("Создать тусовку");
      await s.waitForNoText("Сервер не отвечает");
    }));
});

describe("главная", () => {
  test("создание тусовки, список и удаление", () =>
    withScreen({ client: owner }, async (s) => {
      await s.open();
      await s.press("Создать тусовку");
      await s.fill(s.input("Название"), "Поход на озеро");
      await s.press("Создать");
      await waitFor("админка тусовки", () => /^\/event\/[^/]+\/admin$/.test(s.path()));
      await s.press("← Назад");
      await s.waitForPath("/");
      await s.waitForText("Поход на озеро", "1 участн.");

      await s.page.hover(s.label("Поход на озеро"));
      await s.press("Удалить", "Поход на озеро");
      await s.waitForText("Удалить этот ивент?");
      await s.press("Удалить", "Удалить этот ивент? Все его данные будут потеряны.");
      await s.waitForNoText("Поход на озеро");
      const { json } = await owner.get("/api/events");
      assert.ok(!json.some((e) => e.title === "Поход на озеро"));
    }));

  test("присоединение по номеру и паролю", async () => {
    const event = await createEvent(owner, { title: "Секретный сплав", password: "верёвка" });
    await withScreen({ client: anna }, async (s) => {
      await s.open();
      await s.press("Присоединиться к тусовке");
      await s.fill(s.input("Номер тусовки"), "12");
      await s.press("Присоединиться");
      await s.waitForText("Номер тусовки — 6 цифр");
      await s.fill(s.input("Номер тусовки"), event.code);
      await s.press("Присоединиться");
      await s.waitForText("Тусовка «Секретный сплав» под паролем");
      await s.fill(s.input("Пароль"), "не тот");
      await s.press("Присоединиться");
      await s.waitForText("Неверный пароль");
      await s.fill(s.input("Пароль"), "верёвка");
      await s.press("Присоединиться");
      await s.waitForPath(`/event/${event.id}/survey`);
      await s.waitForText("Опросник");
    });
  });

  test("чужая тусовка не открывается и не видна в списке", async () => {
    const event = await createEvent(owner, { title: "Только для своих" });
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`/event/${event.id}/statistics`);
      await s.page.waitForNetworkIdle();
      await s.waitForText("Нет доступа к этой тусовке");
      assert.ok(!(await s.sees("Только для своих")));
      await s.open();
      await s.waitForText("Создать тусовку");
      assert.ok(!(await s.sees("Только для своих")));
    });
  });

  test("запоздавший ответ не затирает список", async () => {
    await createEvent(owner, { title: "Свежая тусовка" });
    await withScreen({ client: owner }, async (s) => {
      let held;
      await s.page.setRequestInterception(true);
      s.page.on("request", (r) => {
        // Первый запрос списка уходит до того, как известно, кто вошёл.
        if (!held && new URL(r.url()).pathname === "/api/events") held = r;
        else r.continue();
      });
      await s.open();
      await s.waitForText("Свежая тусовка");
      await held.respond({ status: 200, contentType: "application/json", body: "[]" });
      await sleep(500);
      assert.ok(await s.sees("Свежая тусовка"));
    });
  });

  test("на телефоне админу видны все вкладки", () =>
    withScreen({ client: owner, phone: true }, async (s) => {
      await s.open();
      await s.waitForText("Админка");
      const { left, right } = await s.rect(s.control("Админка"));
      assert.ok(left >= 0 && right <= 375, `вкладка на ${left}–${right}`);
      await s.press("Админка");
      await s.waitForText("Все тусовки");
      assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth), 375);
    }));
});

describe("язык и тема", () => {
  test("язык сохраняется и переключается во всех вкладках", () =>
    withScreen({ client: owner }, async (s) => {
      await s.open();
      await s.press("EN");
      await s.waitForText("Create event");
      await s.page.reload();
      await s.waitForText("Create event");

      const other = await s.page.browserContext().newPage();
      await other.goto(app.base);
      await other.locator(s.control("RU")).click();
      await other.close();
      await s.page.bringToFront();
      await s.waitForText("Создать тусовку");
    }));

  test("тема: как в системе, светлая, тёмная", () =>
    withScreen({ client: owner }, async (s) => {
      const theme = () => s.page.evaluate(() => document.documentElement.dataset.theme);
      const becomes = (value) => waitFor(`тема ${value}`, async () => (await theme()) === value);
      await s.page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
      await s.open();
      await s.waitForText("Создать тусовку");
      await becomes("dark");
      await s.press("◐");
      await becomes("light");
      await s.page.reload();
      await s.waitForText("Создать тусовку");
      await becomes("light");
      await s.press("☀");
      await becomes("dark");
      await s.press("☽");
      await s.page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
      await becomes("light");
    }));
});

describe("шаблоны", () => {
  const modal = ".fixed.inset-0";
  const save = (s) => s.press("Сохранить");
  const closed = (s) => waitFor("закрытие окна", async () => !(await s.page.$(modal)));
  // n-е поле с подсказкой (с 1), когда в окне их несколько.
  const nth = (placeholder, n) => `::-p-xpath((//input[@placeholder="${placeholder}"])[${n}])`;

  test("редактор показывает данные своего шаблона", async () => {
    for (const body of [
      {
        name: "Шашлыки",
        blockTypes: ["food", "tent"],
        equipmentItems: [{ name: "Котёл", quantity: "1 шт", itemMode: "buy" }],
      },
      { name: "Сплав", blockTypes: ["menu"], equipmentItems: [] },
    ]) {
      assert.equal((await owner.post("/api/event-templates", body)).status, 201);
    }
    await withScreen({ client: owner }, async (s) => {
      s.page.on("dialog", (d) => d.accept());
      const fields = () => s.values(`${modal} input`);
      const close = async () => {
        await s.press("Отмена");
        await closed(s);
      };
      await s.open();
      await s.press("Шаблоны");
      // Карточка: разделы и сводка вещей.
      await s.waitForText("Палатки", "котёл", "нет");
      assert.ok(!(await s.sees("Базовый расход")));

      await s.press("Изменить", "Шашлыки");
      await s.page.waitForSelector(modal);
      await s.waitForText("Изменить шаблон");
      for (const value of ["Шашлыки", "Котёл", "1 шт"]) {
        assert.ok((await fields()).includes(value), `нет «${value}»`);
      }
      assert.ok(await s.isChosen("Еда"));
      assert.ok(!(await s.isChosen("Меню")));
      assert.ok(!(await s.sees("Базовый расход продуктов")));

      // Брошенный черновик не попадает ни в другой шаблон, ни обратно в этот.
      await s.fill(s.hinted("Например: Шашлыки"), "Черновик");
      await close();
      await s.press("Изменить", "Сплав");
      assert.equal(await s.value(s.hinted("Например: Шашлыки")), "Сплав");
      assert.ok(!(await fields()).includes("Котёл"));
      await close();
      await s.press("Изменить", "Шашлыки");
      assert.equal(await s.value(s.hinted("Например: Шашлыки")), "Шашлыки");

      await s.fill(s.hinted("Например: Шашлыки"), "Шашлыки у реки");
      await s.press("Палатки");
      await s.press("Меню");
      await s.press("Взять своё");
      await save(s);
      await closed(s);
      await s.waitForText("Шашлыки у реки");

      await s.press("Добавить");
      await s.waitForText("Новый шаблон события");
      assert.equal(await s.value(s.hinted("Например: Шашлыки")), "");
      await s.fill(s.hinted("Например: Шашлыки"), "Байдарки");
      await s.press("Добавить вещь");
      await s.fill(s.hinted("Например: Котелок"), "Весло");
      await s.press("Добавить вещь"); // пустая строка не сохранится
      await save(s);
      await closed(s);
      await s.waitForText("Байдарки", "весло");
      await s.press("Удалить", "Байдарки");
      await s.waitForNoText("Байдарки");
    });

    const saved = (await owner.get("/api/event-templates")).json;
    assert.deepEqual(saved.map((t) => t.name).sort(), ["Сплав", "Шашлыки у реки"]);
    const edited = saved.find((t) => t.name === "Шашлыки у реки");
    assert.ok(!("foodNorms" in edited));
    assert.deepEqual(JSON.parse(edited.blockTypes), ["food", "menu"]);
    assert.deepEqual(JSON.parse(edited.equipmentItems), [
      { name: "Котёл", quantity: "1 шт", itemMode: "bring" },
    ]);
  });

  test("блюдо добавляется через окно, меняется и удаляется", async () => {
    await withScreen({ client: owner, phone: true }, async (s) => {
      s.page.on("dialog", (d) => d.accept());
      await s.open();
      await s.press("Шаблоны");
      await s.press("Блюда");
      await s.waitForText("Пока нет блюд");

      await s.press("Добавить");
      await s.waitForText("Новое блюдо", "Продукты на одного человека");
      await s.fill(s.hinted("Например: Плов"), "Плов");
      await s.fill(s.hinted("Продукт"), "Рис");
      await s.fill(s.hinted("Кол-во"), "100");
      assert.deepEqual(await s.values(`${modal} input[aria-label="Единица"]`), ["г"]);
      await s.press("Добавить продукт");
      await s.fill(nth("Продукт", 2), "Говядина");
      await s.fill(nth("Кол-во", 2), "120");
      await s.press("Добавить продукт"); // пустая строка не сохранится
      await save(s);
      await closed(s);
      await s.waitForText("Блюда · 1 · количество на одного человека", "рис 100 г · говядина 120 г");

      // Дубль не сохраняется, окно остаётся открытым с ошибкой.
      await s.press("Добавить");
      await s.fill(s.hinted("Например: Плов"), "  ПЛОВ ");
      await save(s);
      await s.waitForText("Блюдо с таким названием уже есть");
      await s.press("Отмена");
      await closed(s);

      await s.press("Изменить", "Плов");
      await s.waitForText("Изменить блюдо");
      assert.deepEqual(await s.values(`${modal} input`), ["Плов", "Рис", "100", "г", "Говядина", "120", "г"]);
      await s.fill(s.hinted("Например: Плов"), "Плов узбекский");
      await s.press("Убрать"); // первая строка — рис
      await save(s);
      await closed(s);
      await s.waitForText("Плов узбекский", "говядина 120 г");
      assert.ok(!(await s.sees("рис 100 г")));

      await s.press("Удалить", "Плов узбекский");
      await s.waitForText("Пока нет блюд");
    });
    assert.deepEqual((await owner.get("/api/dishes")).json, []);
  });
});

describe("окна", () => {
  const modal = ".fixed.inset-0";

  // Крутит колесо над окном и ждёт, пока элемент целиком окажется на экране.
  const scrollTo = (s, selector, wheel) =>
    waitFor(`прокрутка до ${selector}`, async () => {
      await s.page.mouse.wheel({ deltaY: wheel });
      const { top, bottom, screen } = await s.rect(selector);
      return top >= 0 && bottom <= screen;
    });
  const reachesBothEnds = async (s, first, last) => {
    const { width, height } = s.page.viewport();
    await s.page.mouse.move(width / 2, height / 2);
    await scrollTo(s, last, 400);
    await scrollTo(s, first, -400);
    await scrollTo(s, last, 400);
  };

  test("длинный шаблон листается от начала до конца", async () => {
    const equipmentItems = Array.from({ length: 30 }, (_, i) => ({
      name: `Вещь ${i}`,
      quantity: "1 шт",
      itemMode: "bring",
    }));
    const created = await owner.post("/api/event-templates", {
      name: "Длинный",
      blockTypes: ["food"],
      equipmentItems,
    });
    assert.equal(created.status, 201);
    for (const phone of [false, true]) {
      await withScreen({ client: owner, phone }, async (s) => {
        await s.open();
        await s.press("Шаблоны");
        await s.press("Изменить", "Длинный");
        await s.page.waitForSelector(modal);
        await reachesBothEnds(s, `${modal} h2`, s.control("Добавить вещь"));
      });
    }
    assert.equal((await owner.del(`/api/event-templates/${created.json.id}`)).status, 200);
  });

  test("окно со списком блоков листается на телефоне", async () => {
    const event = await trip("Окно блоков");
    await withScreen({ client: owner, phone: true }, async (s) => {
      await s.open(`${event.page}/admin`);
      await s.press("Добавить блок");
      await s.page.waitForSelector(modal);
      await reachesBothEnds(s, `${modal} h2`, `${modal} .grid button:last-child`);
    });
  });

  test("окно новой тусовки листается на низком экране", () =>
    withScreen({ client: owner, phone: true }, async (s) => {
      // Телефон боком.
      await s.page.setViewport({ width: 667, height: 320, isMobile: true, hasTouch: true });
      await s.open();
      await s.press("Создать тусовку");
      await s.page.waitForSelector(modal);
      await reachesBothEnds(s, `${modal} h2`, `${modal} button[type=submit]`);
    }));
});

describe("опросник", () => {
  test("ответы сохраняются, повторное сохранение не даёт ложного конфликта", async () => {
    const event = await trip("Опрос");
    await addBlock(owner, event, "date_place", DATES);
    await addBlock(owner, event, "alcohol");
    await withScreen({ client: gosha, phone: true }, async (s) => {
      for (let i = 0; i < 2; i++) {
        await s.open(`${event.page}/survey`);
        await s.waitForText("Что вы пьёте?");
        if (i === 0) {
          await s.press("Не пью");
          await s.fill(s.input("Дата приезда"), "2026-12-06");
        }
        await s.press("Сохранить ответы");
        await s.waitForPath(`${event.page}/statistics`);
      }
      await s.open(`${event.page}/survey`);
      await waitFor("сохранённый ответ", () => s.isChosen("Не пью"));
      assert.equal(await s.value(s.input("Дата приезда")), "2026-12-06");
    });
  });

  test("отметка «Беру» не стирает несохранённые ответы", async () => {
    const event = await trip("Черновик ответов");
    await addBlock(owner, event, "date_place", DATES);
    await addBlock(owner, event, "alcohol");
    const gear = await addBlock(owner, event, "equipment");
    await addItem(owner, event, gear, "Котелок", { itemMode: "bring" });
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/survey`);
      await s.waitForText("Котелок");
      await s.press("Не пью");
      await s.fill(s.input("Дата приезда"), "2026-12-07");
      await s.press("Беру");
      await s.waitForText("Гоша берёт");
      assert.ok(await s.isChosen("Не пью"));
      assert.equal(await s.value(s.input("Дата приезда")), "2026-12-07");
    });
  });

  test("последнее место в машине: кто не успел, видит, что мест нет", async () => {
    const event = await trip("Машина");
    const transport = await addBlock(owner, event, "transport");
    const car = await addItem(owner, event, transport, "Нива", { transportType: "car", totalSeats: 2 });
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/survey`);
      await s.press("Пассажиром");
      await s.waitForText("1 свободных мест");
      const claim = { blockItemId: car, claimType: "book_seat" };
      assert.equal((await owner.post(`${event.url}/claims`, claim)).status, 200);
      await s.press("Сесть");
      await s.waitForText("Свободных мест здесь больше нет", "Мест нет");
      assert.ok(!(await s.has("Сесть")));
    });
  });

  test("на телефоне доступны «Назад», нижние вкладки и «Сохранить»", async () => {
    const event = await trip("Телефон");
    const gear = await addBlock(owner, event, "equipment");
    for (let i = 1; i <= 15; i++) await addItem(owner, event, gear, `Вещь ${i}`, { itemMode: "bring" });
    await withScreen({ client: gosha, phone: true }, async (s) => {
      await s.open(`${event.page}/survey`);
      await s.waitForText("Вещь 15");
      const tabs = await s.rect("nav.fixed");
      assert.equal(Math.round(tabs.bottom), tabs.screen);
      const save = await s.rect(s.control("Сохранить ответы"));
      assert.ok(save.bottom <= tabs.top + 1, `кнопка до ${save.bottom}, вкладки с ${tabs.top}`);
      assert.ok(tabs.top - save.bottom < 40, "кнопка висит далеко от нижнего края");

      await s.click("nav.fixed a[href$='/admin']");
      await s.waitForPath(`${event.page}/admin`);
      await s.press("← Назад");
      await s.waitForPath("/");
    });
  });
});

describe("деньги на экране", () => {
  const row = (s, name) =>
    s.page.$$eval(
      "tbody tr",
      (rows, n) =>
        rows
          .map((r) => [...r.cells].map((c) => c.innerText.trim()))
          .find((cells) => cells[0] === n),
      name
    );

  test("покупка, внесённая в админке, попадает в расчёт", async () => {
    const event = await trip("Расчёт");
    await addBlock(owner, event, "custom");
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/admin`);
      await s.press("Добавить");
      await s.fill(s.hinted("Название"), "Дрова");
      await s.fill(s.hinted("Цена"), "90.50");
      await s.page.select("form select", ownerId);
      await s.page.$eval("form", (form) => form.requestSubmit());
      await s.waitForText("Дрова");
      await s.press("Статистика");
      await s.waitForText("Общие затраты: 90.50");
      assert.deepEqual(await row(s, "Owner"), [
        "Owner", "+90.50", "45.25", "—", "—", "—", "+45.25", "Ему должны",
      ]);
      assert.deepEqual(await row(s, "Гоша"), [
        "Гоша", "—", "45.25", "—", "—", "—", "-45.25", "45.25 → Owner",
      ]);
    });
    await withScreen({ client: gosha, phone: true }, async (s) => {
      await s.open(`${event.page}/statistics`);
      await s.waitForText("+45.25", "-45.25");
    });
  });

  test("чужая покупка появляется без перезагрузки страницы", async () => {
    const event = await trip("Обновление");
    const block = await addBlock(owner, event, "custom");
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/statistics`);
      await s.waitForText("Финансы");
      // Сразу после открытия, до первого опроса: такое изменение тоже нельзя пропустить.
      await addItem(owner, event, block, "Лодка", { cost: 40, buyerUserId: ownerId });
      await waitFor("новая сумма", () => s.sees("Общие затраты: 40.00"), 20_000);
      assert.equal((await row(s, "Гоша")).at(-1), "20.00 → Owner");
      // И следующее, когда страница уже обновлялась.
      await addItem(owner, event, block, "Весло", { cost: 20, buyerUserId: ownerId });
      await waitFor("вторая сумма", () => s.sees("Общие затраты: 60.00"), 20_000);

      // Без изменений страница данные заново не грузит.
      let loads = 0;
      s.page.on("response", (r) => {
        if (r.url().endsWith(event.url)) loads++;
      });
      await s.page.waitForResponse((r) => r.url().endsWith("/sync"));
      await sleep(500);
      assert.equal(loads, 0);
    });
  });

  test("в опроснике и админке чужие изменения тоже появляются сами", async () => {
    const event = await trip("Обновление везде");
    const block = await addBlock(owner, event, "equipment");
    for (const page of ["survey", "admin"]) {
      await withScreen({ client: gosha }, async (s) => {
        await s.open(`${event.page}/${page}`);
        await s.waitForText("Материалы и оснастка");
        await addItem(owner, event, block, `Вещь для ${page}`, { itemMode: "bring" });
        await waitFor("новая вещь", () => s.sees(`Вещь для ${page}`), 20_000);
      });
    }
  });

  test("чужое удаление тоже видно без перезагрузки страницы", async () => {
    const event = await trip("Удаление");
    const block = await addBlock(owner, event, "equipment");
    const old = await addItem(owner, event, block, "Старая вещь", { itemMode: "bring" });
    await addItem(owner, event, block, "Новая вещь", { itemMode: "bring" });
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/admin`);
      await s.waitForText("Старая вещь");
      const gone = await owner.del(`${event.url}/blocks/${block}/items?itemId=${old}`);
      assert.equal(gone.status, 200);
      await waitFor("пропала вещь", async () => !(await s.sees("Старая вещь")), 20_000);
      assert.ok(await s.sees("Новая вещь"));
    });
  });
});
