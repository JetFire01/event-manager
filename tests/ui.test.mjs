import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { createBrowser } from "./browser.mjs";
import { createClient } from "@libsql/client";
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

// Первый заход в тусовку открывает опросник; в тестах разделов он уже позади.
async function visited(event, ...clients) {
  for (const client of clients) assert.equal((await client.post(`${event.url}/visit`)).status, 200);
}

// Тусовка владельца, в которой уже есть Гоша.
async function trip(title) {
  const event = await createEvent(owner, { title });
  assert.equal((await gosha.post("/api/events/join", { code: event.code })).status, 201);
  await visited(event, owner, gosha);
  return { ...event, page: `/event/${event.id}` };
}

// Тусовка владельца, в которой уже есть Аня: лимит присоединений Гоши (15 за 15 минут) к
// поздним тестам уже выбран.
async function annaTrip(title, data = {}) {
  const event = await createEvent(owner, { title, ...data });
  assert.equal((await anna.post("/api/events/join", { code: event.code })).status, 201);
  await visited(event, owner, anna);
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
      // Первый заход в тусовку — на опросник, и у организатора тоже.
      await waitFor("опросник тусовки", () => /^\/event\/[^/]+\/survey$/.test(s.path()));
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

  test("в окне создания — даты и место, они сразу в разделе «Даты»", () =>
    withScreen({ client: owner }, async (s) => {
      await s.open();
      await s.press("Создать тусовку");
      await s.fill(s.input("Название"), "Сплав с датами");
      await s.fill('[aria-label="Начало"]', "2027-07-06");
      await s.fill('[aria-label="Время начала"]', "10:00");
      await s.fill('[aria-label="Конец"]', "2027-07-01");
      await s.fill(s.input("Место"), "Вуокса");
      await s.press("Создать");
      await s.waitForText("Конец раньше начала");
      await s.fill('[aria-label="Конец"]', "2027-07-08");
      await s.press("Создать");
      await waitFor("опросник тусовки", () => /^\/event\/[^/]+\/survey$/.test(s.path()));
      const id = s.path().split("/")[2];
      const { blocks } = (await owner.get(`/api/events/${id}`)).json;
      const config = JSON.parse(blocks.find((b) => b.type === "date_place").config);
      assert.deepEqual(config, { startDate: "2027-07-06", startTime: "10:00", endDate: "2027-07-08", place: "Вуокса" });
      await s.open(`/event/${id}/dates`);
      await s.waitForText("6–8 июля", "Вуокса");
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
      await s.open(`/event/${event.id}/overview`);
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
  // Пилюля справочника: в ней ещё количество («Транспорт 4»).
  const pill = (name) => `::-p-xpath(//button[@aria-pressed][starts-with(normalize-space(), ${JSON.stringify(name)})])`;
  const openTab = async (s, name) => {
    await s.click(pill(name));
    await waitFor(`вкладка ${name}`, async () => (await s.page.$eval(pill(name), (e) => e.ariaPressed)) === "true");
  };

  test("редактор показывает данные своего шаблона", async () => {
    for (const body of [
      {
        name: "Шашлыки",
        equipmentItems: [{ name: "Котёл", quantity: "1 шт", itemMode: "buy" }],
      },
      { name: "Сплав", equipmentItems: [] },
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
      // В просмотре — только названия, без вещей и кнопок в строках.
      await s.waitForText("События · 2", "Сплав", "Шашлыки");
      assert.ok(!(await s.sees("котёл")));
      assert.ok(!(await s.sees("Разделы")));
      assert.ok(!(await s.has("Удалить")));

      await s.press("Изменить");
      await s.waitForText("Режим редактирования");
      await s.press("Изменить", "Шашлыки");
      await s.page.waitForSelector(modal);
      await s.waitForText("Изменить шаблон");
      for (const value of ["Шашлыки", "Котёл", "1 шт"]) {
        assert.ok((await fields()).includes(value), `нет «${value}»`);
      }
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
      await s.waitForText("Байдарки");
      await s.press("Удалить", "Байдарки");
      await s.waitForNoText("Байдарки");
      await s.press("Готово");
      await s.waitForNoText("Режим редактирования");
      assert.ok(!(await s.has("Удалить")));
    });

    const saved = (await owner.get("/api/event-templates")).json;
    assert.deepEqual(saved.map((t) => t.name).sort(), ["Сплав", "Шашлыки у реки"]);
    const edited = saved.find((t) => t.name === "Шашлыки у реки");
    assert.ok(!("foodNorms" in edited));
    assert.ok(!("blockTypes" in edited));
    assert.deepEqual(JSON.parse(edited.equipmentItems), [
      { name: "Котёл", quantity: "1 шт", itemMode: "bring" },
    ]);
  });

  test("блюдо добавляется через окно, меняется и удаляется", async () => {
    await withScreen({ client: owner, phone: true }, async (s) => {
      s.page.on("dialog", (d) => d.accept());
      await s.open();
      await s.press("Шаблоны");
      await openTab(s, "Блюда");
      await s.waitForText("Пока нет блюд");

      await s.press("Изменить");
      await s.press("Добавить");
      await s.waitForText("Новое блюдо", "Продукты на одного человека");
      await s.fill(s.hinted("Например: Плов"), "Плов");
      await s.fill(s.hinted("Продукт"), "Рис");
      await s.fill(s.hinted("Кол-во"), "100");
      // Единица — кнопками г / шт / мл, по умолчанию граммы.
      const units = () =>
        s.page.$$eval(`${modal} [role=group][aria-label="Единица"]`, (groups) =>
          groups.map((g) => g.querySelector("[aria-pressed=true]")?.textContent ?? "")
        );
      assert.deepEqual(
        await s.page.$$eval(`${modal} [role=group][aria-label="Единица"] button`, (list) => list.map((b) => b.textContent)),
        ["г", "шт", "мл"]
      );
      assert.deepEqual(await units(), ["г"]);
      await s.press("Добавить продукт");
      await s.fill(nth("Продукт", 2), "Говядина");
      await s.fill(nth("Кол-во", 2), "120");
      await s.click(`::-p-xpath((//*[@role="group"][@aria-label="Единица"])[2]//button[normalize-space()="шт"])`);
      assert.deepEqual(await units(), ["г", "шт"]);
      await s.press("Добавить продукт"); // пустая строка не сохранится
      await save(s);
      await closed(s);
      await s.waitForText("Блюда · 1 · количество на одного человека", "рис 100 г · говядина 120 шт");

      // Дубль не сохраняется, окно остаётся открытым с ошибкой.
      await s.press("Добавить");
      await s.fill(s.hinted("Например: Плов"), "  ПЛОВ ");
      await save(s);
      await s.waitForText("Блюдо с таким названием уже есть");
      await s.press("Отмена");
      await closed(s);

      await s.press("Изменить", "Плов");
      await s.waitForText("Изменить блюдо");
      assert.deepEqual(await s.values(`${modal} input`), ["Плов", "Рис", "100", "Говядина", "120"]);
      assert.deepEqual(await units(), ["г", "шт"]);
      await s.click(`::-p-xpath((//*[@role="group"][@aria-label="Единица"])[2]//button[normalize-space()="мл"])`);
      await s.fill(s.hinted("Например: Плов"), "Плов узбекский");
      await s.press("Убрать"); // первая строка — рис
      await save(s);
      await closed(s);
      await s.waitForText("Плов узбекский", "говядина 120 мл");
      assert.ok(!(await s.sees("рис 100 г")));

      await s.press("Удалить", "Плов узбекский");
      await s.waitForText("Пока нет блюд");
    });
    assert.deepEqual((await owner.get("/api/dishes")).json, []);
  });

  test("пилюли: порядок, количество, смена вкладки выходит из режима «Изменить»", async () => {
    const created = [
      await owner.post("/api/lodging-templates", { name: "Палатка Хаба", seats: 3 }),
      await owner.post("/api/lodging-templates", { name: "Гамак", seats: 1, price: 0 }),
      await owner.post("/api/activity-templates", { name: "Рафтинг", description: "Инструктор, 3 часа", seats: 24 }),
    ];
    assert.ok(created.every((r) => r.status === 201));
    await withScreen({ client: owner }, async (s) => {
      await s.open();
      await s.press("Шаблоны");
      await s.waitForText("Ночлег 2");
      const count = async (url) => (await owner.get(url)).json.length;
      const pills = await s.page.$$eval("button[aria-pressed]", (list) => list.map((e) => e.innerText.replace(/\s+/g, " ")));
      assert.deepEqual(pills, [
        `События ${await count("/api/event-templates")}`,
        `Транспорт ${await count("/api/transport-templates")}`,
        "Ночлег 2",
        `Блюда ${await count("/api/dishes")}`,
        "Активности 1",
      ]);

      await openTab(s, "Ночлег");
      await s.waitForText("Ночлег · 2", "Гамак", "1 место", "3 места");
      await s.press("Изменить");
      await s.waitForText("Режим редактирования");
      await openTab(s, "Активности");
      await s.waitForNoText("Режим редактирования");
      await s.waitForText("инструктор, 3 часа · до 24 человек");
      assert.ok(await s.has("Изменить"));
      assert.ok(!(await s.has("Готово")));
    });
    for (const [url, res] of [
      ["/api/lodging-templates", created[0]],
      ["/api/lodging-templates", created[1]],
      ["/api/activity-templates", created[2]],
    ]) {
      assert.equal((await owner.del(`${url}/${res.json.id}`)).status, 200);
    }
  });

  test("транспорт добавляется, меняется и удаляется на телефоне", async () => {
    await withScreen({ client: owner, phone: true }, async (s) => {
      s.page.on("dialog", (d) => d.accept());
      const seats = `${modal} input[aria-label="Мест"]`;
      await s.open();
      await s.press("Шаблоны");
      await openTab(s, "Транспорт");
      await s.waitForText("Пока нет шаблонов транспорта");
      await s.press("Изменить");
      await s.press("Добавить");
      await s.waitForText("Новый шаблон транспорта");

      // Машина без мест не сохраняется.
      await s.fill(s.hinted("Например: Шкода Пети"), "Шкода Пети");
      await save(s);
      await s.waitForText("Укажите количество мест");
      await s.fill(seats, "5");
      await s.fill(s.hinted("багажник на крыше"), "Багажник на крыше");
      await save(s);
      await closed(s);
      await s.waitForText("Транспорт · 1", "машина · 5 мест · багажник на крыше");

      // У «Автобус, поезд…» поля «Мест» нет.
      await s.press("Добавить");
      await s.waitForText("Новый шаблон транспорта");
      await s.press("Автобус, поезд…");
      assert.equal(await s.page.$(seats), null);
      await s.fill(s.hinted("Например: Шкода Пети"), "Поезд Женева → Безансон");
      await s.fill(s.hinted("багажник на крыше"), "~3 ч 20 мин");
      await save(s);
      await closed(s);
      await s.waitForText("Транспорт · 2", "другое · без мест · ~3 ч 20 мин");

      // Правка: окно с данными шаблона, машина становится «другим».
      await s.press("Изменить", "Шкода Пети");
      await s.waitForText("Изменить шаблон транспорта");
      assert.equal(await s.value(seats), "5");
      await s.fill(s.hinted("Например: Шкода Пети"), "Автобус");
      await s.press("Автобус, поезд…");
      await save(s);
      await closed(s);
      await s.waitForText("другое · без мест · багажник на крыше");

      await s.press("Удалить", "Автобус");
      await s.waitForText("Транспорт · 1");
      await s.press("Удалить", "Поезд Женева → Безансон");
      await s.waitForText("Пока нет шаблонов транспорта");
    });
    assert.deepEqual((await owner.get("/api/transport-templates")).json, []);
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
      equipmentItems,
    });
    assert.equal(created.status, 201);
    for (const phone of [false, true]) {
      await withScreen({ client: owner, phone }, async (s) => {
        await s.open();
        await s.press("Шаблоны");
        await s.press("Изменить");
        await s.press("Изменить", "Длинный");
        await s.page.waitForSelector(modal);
        await reachesBothEnds(s, `${modal} h2`, s.control("Добавить вещь"));
      });
    }
    assert.equal((await owner.del(`/api/event-templates/${created.json.id}`)).status, 200);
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
  test("первый заход — на опросник; после «Сохранить ответы» вкладки нет", async () => {
    const created = await createEvent(owner, { title: "Опрос" });
    const event = { ...created, page: `/event/${created.id}` };
    const dates = await addBlock(owner, event, "date_place", DATES);
    const alcohol = await addBlock(owner, event, "alcohol");
    assert.equal((await anna.post("/api/events/join", { code: event.code })).status, 201);
    const tab = (s) => s.has("Опросник", "Событие");

    // Первый раз — на опросник, откуда бы ни открыли. Второй — куда открыли.
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/dates`);
      await s.waitForPath(`${event.page}/survey`);
      await s.open(`${event.page}/dates`);
      await s.waitForText("5–8 декабря");
      assert.equal(s.path(), `${event.page}/dates`);
      assert.ok(await tab(s), "опросник ещё не заполнен — вкладка есть");
    });

    await withScreen({ client: anna, phone: true }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForPath(`${event.page}/survey`);
      await s.waitForText("Что вы пьёте?");
      await s.press("Не пью");
      await s.fill(s.input("Дата приезда"), "2026-12-06");
      await s.press("Сохранить ответы");
      await s.waitForPath(`${event.page}/overview`);
      await waitFor("вкладки пропали", async () => !(await tab(s)));
      assert.equal(await s.page.$("nav.fixed"), null);
      // Опросник больше не открывается: ссылки на него (например, из бота) ведут в «Обзор».
      await s.open(`${event.page}/survey`);
      await s.waitForPath(`${event.page}/overview`);
      await s.waitForText("Обзор");
      assert.ok(!(await tab(s)));
    });

    const { participants } = (await owner.get(event.url)).json;
    const me = participants.find((p) => p.user.nickname === "Аня");
    assert.ok(me.surveyDoneAt);
    const answer = (blockId) => JSON.parse(me.surveyResponses.find((r) => r.blockId === blockId).response);
    assert.equal(answer(dates).startDate, "2026-12-06");
    assert.ok(Object.keys(answer(alcohol)).length > 0);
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
    const car = await addItem(owner, event, transport, "Нива", { transportType: "car", totalSeats: 1 });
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

      await s.click("nav.fixed a[href$='/overview']");
      await s.waitForPath(`${event.page}/overview`);
      await s.press("← Назад");
      await s.waitForPath("/");
    });
  });
});

describe("ответы после опросника", () => {
  const pressed = (s, label) => s.page.$eval(s.control(label), (b) => b.getAttribute("aria-pressed"));
  const annaIn = async (event) =>
    (await owner.get(event.url)).json.participants.find((p) => p.user.nickname === "Аня");

  test("«Еду» или «Не еду» — в «Обзоре»", async () => {
    const event = await annaTrip("Еду или нет");
    await withScreen({ client: anna }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForText("Не еду");
      await s.press("Не еду");
      await waitFor("ответ «не еду»", async () => (await annaIn(event)).attending === "no");
      await waitFor("кнопка нажата", async () => (await pressed(s, "Не еду")) === "true");
      await s.press("Еду");
      await waitFor("ответ «еду»", async () => (await annaIn(event)).attending === "yes");
    });
  });

  test("«Даты»: подпись у названия, место по дням, «Больше / Меньше всего» отрезками", async () => {
    const created = await createEvent(owner, { title: "Тур по Европе" });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    const block = await addBlock(owner, event, "date_place", { startDate: "2027-05-01", endDate: "2027-05-05", place: "Париж" });
    const config = async () => JSON.parse((await owner.get(event.url)).json.blocks.find((b) => b.id === block).config);
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/dates`);
      await s.waitForText("1–5 мая · 5 дней", "Выбранный день", "Париж");
      // Подпись — рядом с названием раздела, а не у «Изменить».
      const heading = await s.page.$eval("xpath/(//h2[normalize-space()='Даты'])[1]", (h) => h.parentElement.innerText);
      assert.ok(heading.includes("1–5 мая · 5 дней") && !heading.includes("Изменить"), heading);
      const text = await s.text();
      assert.ok(!text.includes("На все дни"), text);
      assert.ok(text.indexOf("Выбранный день") < text.indexOf("Погода"), "погода — после выбранного дня");
      assert.ok(text.indexOf("Погода") < text.indexOf("За всю поездку"), text);
      assert.equal(text.split("Париж").length - 1, 1, "место — только в выбранном дне");

      // Свои даты 2–3 мая, второе место — Берлин со своими датами.
      await s.press("Изменить");
      await s.fill('[aria-label="Приезжаю"]', "2027-05-02");
      await s.fill('[aria-label="Уезжаю"]', "2027-05-03");
      await s.press("Добавить место");
      await s.fill('input[aria-label="Место 2"]', "Берлин");
      await s.press("Даты", "Место 2");
      await s.fill('[aria-label="Место 2, С"]', "2027-05-03");
      await s.fill('[aria-label="Место 2, С, время"]', "18:00");
      await s.fill('[aria-label="Место 2, По"]', "2027-05-02");
      await s.press("Готово");
      await s.waitForText("Конец раньше начала");
      await s.fill('[aria-label="Место 2, По"]', "2027-05-05");
      await s.press("Готово");
      await s.waitForText("За всю поездку");
      assert.deepEqual(await config(), {
        startDate: "2027-05-01",
        startTime: "",
        endDate: "2027-05-05",
        endTime: "",
        place: "Париж",
        places: [
          { place: "Париж", startDate: "", startTime: "", endDate: "", endTime: "" },
          { place: "Берлин", startDate: "2027-05-03", startTime: "18:00", endDate: "2027-05-05", endTime: "" },
        ],
      });
      await s.waitForText("1 человек · 2–3 мая", "0 человек · сб, 1 мая, 4–5 мая");
      await s.click('[aria-label="3: 1"]');
      await s.waitForText("Берлин с 18:00");
      await s.click('[aria-label="1: 0"]');
      await waitFor("в первый день — Париж", async () => (await s.text()).includes("Париж") && !(await s.text()).includes("Берлин"));

      // Убрать место и закрыть «Даты» — снова одно место на все дни.
      await s.press("Изменить");
      await s.waitForText("Место 2");
      await s.click('[aria-label="Убрать место: Место 2"]');
      await s.waitForNoText("Место 2");
      await s.press("Готово");
      await s.waitForText("За всю поездку");
      const after = await config();
      assert.equal(after.place, "Париж");
      assert.equal(after.places, undefined);
    });
  });

  test("свои даты — в режиме изменения «Дат»", async () => {
    const event = await annaTrip("Свои даты");
    const block = await addBlock(owner, event, "date_place", DATES);
    await withScreen({ client: anna }, async (s) => {
      await s.open(`${event.page}/dates`);
      await s.press("Изменить");
      await s.waitForText("Мои даты", "Не заполнено — значит, на всё время тусовки.");
      await s.fill('[aria-label="Приезжаю"]', "2026-12-07");
      await s.fill('[aria-label="Уезжаю"]', "2026-12-06");
      await s.press("Готово");
      await s.waitForText("Конец раньше начала");
      await s.fill('[aria-label="Уезжаю"]', "2026-12-08");
      await s.press("Готово");
      await s.waitForNoText("Мои даты");
    });
    const mine = (await annaIn(event)).surveyResponses.find((r) => r.blockId === block);
    assert.deepEqual(JSON.parse(mine.response), { startDate: "2026-12-07", endDate: "2026-12-08" });
    // Общие даты не тронуты.
    const { blocks } = (await owner.get(event.url)).json;
    assert.deepEqual(JSON.parse(blocks.find((b) => b.id === block).config), DATES);
  });

  test("транспорт: «Поеду», «Не поеду» и «Доберусь сам» без режима изменения, в одно время — один транспорт", async () => {
    const event = await annaTrip("Как добираемся");
    const transport = await addBlock(owner, event, "transport");
    const car = await addItem(owner, event, transport, "Нива", {
      transportType: "car",
      totalSeats: 2,
      buyerUserId: ownerId,
      departureDate: "2027-07-01",
      startTime: "08:00",
      arrivalTime: "12:00",
    });
    // Электричка без пассажиров тоже видна; выезжает, пока Нива ещё в пути.
    const train = await addItem(owner, event, transport, "Электричка", {
      transportType: "train",
      departureDate: "2027-07-01",
      startTime: "09:00",
    });
    const seats = async () =>
      (await owner.get(event.url)).json.blocks
        .find((b) => b.id === transport)
        .items.flatMap((i) => i.claims.filter((c) => c.claimType === "book_seat").map(() => i.id));

    // Кто платит за машину, в неё сам не попадает: оба места свободны.
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/transport`);
      await s.waitForText("Нива\nМашина\n0/2", "Поезд");
      assert.ok(await s.has("Поеду", "Нива"));
    });
    await withScreen({ client: anna }, async (s) => {
      const disabled = (inside) => s.page.$eval(s.control("Поеду", inside), (b) => b.disabled);
      await s.open(`${event.page}/transport`);
      await s.waitForText("Электричка", "Выезд\n1 июля, 09:00", "Прибытие\n12:00");
      await s.press("Поеду", "Электричка");
      await waitFor("место в электричке", async () => (await seats()).includes(train));
      await s.waitForText("Не поеду", "В это время ты едешь: «Электричка». Чтобы пересесть, сначала нажми там «Не поеду».");
      // В это время уже едет на электричке — в машину не сесть.
      assert.equal(await disabled("Нива"), true);
      await s.press("Не поеду", "Электричка");
      await waitFor("место освободилось", async () => (await seats()).length === 0);
      await waitFor("машина снова доступна", async () => !(await disabled("Нива")));
      assert.ok(!(await s.sees("В это время ты едешь")));

      await s.press("Поеду", "Нива");
      await waitFor("место в машине", async () => (await seats()).includes(car));
      // Сидит в машине — «Доберусь сам» не предлагаем.
      await waitFor("нет «Доберусь сам»", async () => !(await s.has("Доберусь сам")));
      await s.press("Не поеду", "Нива");
      await waitFor("место освободилось", async () => (await seats()).length === 0);

      await s.press("Доберусь сам");
      await waitFor("ответ «сам»", async () => {
        const r = (await annaIn(event)).surveyResponses.find((x) => x.blockId === transport);
        return r && JSON.parse(r.response).mode === "self";
      });
      await s.waitForText("Сами\nАня");
      await s.press("Отменить");
      await waitFor("ответ «пассажир»", async () => {
        const r = (await annaIn(event)).surveyResponses.find((x) => x.blockId === transport);
        return JSON.parse(r.response).mode === "passenger";
      });
    });
  });
});

describe("еда и покупки", () => {
  const DATE_PLACE = { datePlace: { startDate: "2027-07-06", startTime: "", endDate: "2027-07-07", endTime: "", place: "" } };
  const blockOf = async (event, type) => (await owner.get(event.url)).json.blocks.find((b) => b.type === type);
  const names = async (event, type) => (await blockOf(event, type)).items.map((i) => i.name);

  test("кнопки просмотра и режима изменения, блюдо удаляет любой", async () => {
    const event = await annaTrip("Меню на всех", DATE_PLACE);
    const menu = (await blockOf(event, "menu")).id;
    await addItem(owner, event, menu, "Плов", { dayIndex: 0, meal: "dinner" });
    await addItem(owner, event, (await blockOf(event, "food")).id, "Хлеб");
    await withScreen({ client: anna }, async (s) => {
      s.page.on("dialog", (d) => d.accept());
      await s.open(`${event.page}/food`);
      await s.waitForText("Плов", "Сгенерировать список", "Хлеб");
      for (const hidden of ["Импорт", "Экспорт", "Удалить", "Готово"]) assert.ok(!(await s.has(hidden)), hidden);
      assert.ok(await s.has("Куплю"));
      // Блюдо в просмотре — просто текст.
      assert.ok(!(await s.has("Плов")));

      await s.press("Изменить", "Алкоголь");
      await s.waitForText("Режим редактирования", "Импорт", "Экспорт");
      assert.ok(!(await s.has("Изменить")));
      assert.ok(!(await s.has("Куплю")), "в режиме изменения статусов нет");
      await s.press("Плов");
      await s.waitForText("Настройки блюда", "Когда");
      await s.press("Удалить блюдо");
      await s.waitForNoText("Плов");
      assert.deepEqual(await names(event, "menu"), []);

      await s.press("Удалить", "Хлеб");
      await s.waitForNoText("Хлеб");
      assert.deepEqual(await names(event, "food"), []);
      await s.press("Готово");
      await s.waitForNoText("Режим редактирования");
      await s.waitForText("Изменить");
    });
  });

  test("новый алкоголь: бутылки с объёмом, «Пью» и «Не пью»", async () => {
    const event = await annaTrip("Напитки");
    const annaId = (await anna.me()).userId;
    await withScreen({ client: anna }, async (s) => {
      await s.open(`${event.page}/food`);
      await s.waitForText("Алкоголь");
      await s.press("Изменить", "Алкоголь");
      await s.press("Добавить", "Алкоголь");
      await s.waitForText("Новый алкоголь", "Объём 1 бутылки / банки");
      // Литры — объём бутылки не нужен.
      await s.press("л");
      await s.waitForNoText("Объём 1 бутылки / банки");
      await s.press("бут");
      await s.fill('[aria-label="Название"]', "Вино");
      await s.fill('[aria-label="Количество"]', "6");
      await s.fill('[aria-label="Объём 1 бутылки / банки"]', "0,75");
      await s.fill('[aria-label="Цена"]', "60");
      await s.press("Добавить", "Новый алкоголь");
      await s.waitForText("6 бутылок по 0,75 л");
      const block = await blockOf(event, "alcohol");
      assert.deepEqual(JSON.parse(block.items[0].data), { quantity: 6, unit: "bottle", volumeL: 0.75, cost: 60 });

      await s.press("Готово");
      const answer = async () => {
        const me = (await owner.get(event.url)).json.participants.find((p) => p.user.id === annaId);
        const r = me.surveyResponses.find((x) => x.blockId === block.id);
        return r && JSON.parse(r.response);
      };
      const pressed = (label) => s.page.$eval(s.control(label), (b) => b.getAttribute("aria-pressed"));
      await s.press("Пью");
      await waitFor("пью вино", async () => (await answer())?.types?.includes("Вино"));
      assert.deepEqual(await answer(), { preference: "only", types: ["Вино"] });
      await waitFor("кнопка «Пью» нажата", async () => (await pressed("Пью")) === "true");
      await s.press("Не пью");
      await waitFor("не пью", async () => (await answer()).types.length === 0);
      await waitFor("кнопка «Не пью» нажата", async () => (await pressed("Не пью")) === "true");
    });
  });

  test("напиток, как покупка: «Куплю» → «Купил» (без цены — окно цены) → «✓ куплено», в окне — «Уже куплено»", async () => {
    // Без второго участника: лимит присоединений Ани к поздним тестам почти выбран.
    const created = await createEvent(owner, { title: "Куплю пиво" });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    const alcohol = (await blockOf(event, "alcohol")).id;
    const beer = await addItem(owner, event, alcohol, "Пиво", { quantity: 10, unit: "liter" });
    const cheese = await addItem(owner, event, (await blockOf(event, "food")).id, "Сыр");
    const data = async () => JSON.parse((await blockOf(event, "alcohol")).items.find((i) => i.id === beer).data);
    const cheeseData = async () => JSON.parse((await blockOf(event, "food")).items.find((i) => i.id === cheese).data);
    const hint = "Сколько заплатили? Цена попадёт в «Деньги»";
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/food`);
      await s.waitForText("Алкоголь · куплено 0 из 1", "Пиво", "Сыр");
      await s.press("Куплю", "Пиво");
      await s.waitForText("кто покупает: Owner");
      assert.equal((await data()).buyerUserId, ownerId);
      // Цены нет — «Купил» сначала спрашивает её; «Отмена» ничего не меняет.
      await s.press("Купил");
      await s.waitForText(hint);
      await s.press("Отмена");
      await s.waitForNoText(hint);
      assert.equal((await data()).bought, undefined);
      await s.press("Купил");
      await s.fill('input[aria-label="Цена"]', "40");
      await s.press("Готово");
      await s.waitForText("✓ куплено", "Алкоголь · куплено 1 из 1", "40\u00a0BYN");
      assert.deepEqual([(await data()).bought, (await data()).cost], [true, 40]);
      // У покупки так же; пустая цена — просто «куплено».
      await s.press("Куплю", "Сыр");
      await waitFor("сыр взят", async () => (await cheeseData()).buyerUserId === ownerId);
      await s.press("Купил", "Сыр");
      await s.waitForText(hint);
      await s.press("Готово");
      await s.waitForText("Общий список покупок · куплено 1 из 1");
      assert.deepEqual([(await cheeseData()).bought, (await cheeseData()).cost], [true, undefined]);
      // «Уже куплено» в окне напитка снимает отметку. «Изменить» — общий на всю страницу.
      await s.press("Изменить");
      await s.click(s.label("Пиво"));
      await s.waitForText("Уже куплено");
      await s.click('[aria-label="Уже куплено"]');
      await s.press("Сохранить");
      await waitFor("отметка снята", async () => (await data()).bought === false);
      await s.press("Готово");
      await s.waitForText("Алкоголь · куплено 0 из 1");
      // Цена уже есть — отмечает сразу, без окна.
      await s.press("Купил");
      await s.waitForText("Алкоголь · куплено 1 из 1");
      assert.equal(await s.sees(hint), false);
    });
  });

  test("вещь «купить»: «Куплю» в опроснике и «Вещах», «куплено» с окошком цены в «Вещах» и «Моих вещах»", async () => {
    const created = await createEvent(owner, { title: "Купить вещи" });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    const gear = (await blockOf(event, "equipment")).id;
    const bags = await addItem(owner, event, gear, "Пакеты", { itemMode: "buy", quantity: "2" });
    const gas = await addItem(owner, event, gear, "Газ", { itemMode: "buy" });
    const wine = await addItem(owner, event, (await blockOf(event, "alcohol")).id, "Вино");
    const dataOf = async (type, id) => JSON.parse((await blockOf(event, type)).items.find((i) => i.id === id).data);
    const hint = "Сколько заплатили? Цена попадёт в «Деньги»";
    await withScreen({ client: owner }, async (s) => {
      // Опросник: «Куплю» у вещи «купить» и у напитка — сохраняется сразу.
      await s.open(`${event.page}/survey`);
      await s.waitForText("Пакеты", "Кто что покупает", "Вино");
      // Сверху вниз: иначе кнопка выше может оказаться под закреплённой шапкой.
      await s.press("Куплю", "Пакеты");
      await waitFor("пакеты взяты", async () => (await dataOf("equipment", bags)).buyerUserId === ownerId);
      await s.press("Куплю", "Вино");
      await waitFor("вино взято", async () => (await dataOf("alcohol", wine)).buyerUserId === ownerId);

      // «Вещи»: «Куплю» → «Купил».
      await s.open(`${event.page}/items`);
      await s.waitForText("покупает Owner");
      // Переключателя «Моё / Вся тусовка» нет: своё — в «Моих вещах».
      assert.equal(await s.page.$('[role="group"][aria-label="Показать"]'), null);
      await s.press("Куплю", "Газ");
      await waitFor("газ взят", async () => (await dataOf("equipment", gas)).buyerUserId === ownerId);
      // Пока строка «Газ» не обновилась, ближайшая «Купил» — у «Пакетов».
      await waitFor("«Купил» у обеих вещей", () =>
        s.page.$$eval("button", (list) => list.filter((b) => b.textContent.trim() === "Купил").length === 2)
      );
      // У газа нет цены — «Купил» сначала спрашивает её; «Отмена» ничего не меняет.
      await s.press("Купил", "Газ");
      await s.waitForText(hint, "Газ");
      await s.press("Отмена");
      await s.waitForNoText(hint);
      assert.equal((await dataOf("equipment", gas)).bought, undefined);
      await s.press("Купил", "Газ");
      await s.fill('input[aria-label="Цена"]', "12");
      await s.press("Готово");
      await waitFor("газ куплен", async () => (await dataOf("equipment", gas)).bought === true);
      assert.equal((await dataOf("equipment", gas)).cost, 12);
      await s.waitForNoText(hint);

      // «Мои вещи»: «Купить» считается в «Куплено».
      await s.open(`${event.page}/packing`);
      await s.waitForText("Купить", "Алкоголь", "Куплено 1 из 3");
      assert.equal(await s.sees("Упаковано"), false);
      // Без цены отметка сначала спрашивает цену; «Отмена» ничего не меняет.
      await s.click('[aria-label="Пакеты"]');
      await s.waitForText(hint);
      await s.press("Отмена");
      await s.waitForNoText(hint);
      assert.equal((await dataOf("equipment", bags)).bought, undefined);
      await s.click('[aria-label="Пакеты"]');
      await s.fill('input[aria-label="Цена"]', "6");
      await s.press("Готово");
      await s.waitForText("Куплено 2 из 3");
      const bagData = await dataOf("equipment", bags);
      assert.deepEqual([bagData.bought, bagData.cost, bagData.quantity], [true, 6, "2"]);
      // Снять отметку можно всегда.
      await s.click('[aria-label="Газ"]');
      await s.waitForText("Куплено 1 из 3");
      assert.equal((await dataOf("equipment", gas)).bought, false);

      await s.open(`${event.page}/items`);
      await s.waitForText("купил Owner", "покупает Owner", "✓ куплено");
      // Цена у газа уже есть — «Купил» отмечает сразу, без окна.
      await s.press("Купил", "Газ");
      await waitFor("газ снова куплен", async () => (await dataOf("equipment", gas)).bought === true);
      assert.equal(await s.sees(hint), false);
      assert.equal((await dataOf("equipment", gas)).cost, 12);
    });
  });

  test("цена с валютой, «Готово» у каждого блока, список покупок на один день", async () => {
    const created = await createEvent(owner, { title: "Покупки на день", ...DATE_PLACE });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    await addItem(owner, event, (await blockOf(event, "food")).id, "Мясо", { quantity: 2, unit: "kg", cost: 35, buyerUserId: ownerId });
    await addItem(owner, event, (await blockOf(event, "food")).id, "Хлеб");
    const dish = await owner.post("/api/dishes", {
      name: "Пельмени на день",
      ingredients: [{ product: "Фарш", quantity: "1200", unit: "г" }, { product: "Сметана", quantity: "1", unit: "шт" }],
    });
    assert.equal(dish.status, 201, dish.text);
    const menu = (await blockOf(event, "menu")).id;
    await addItem(owner, event, menu, "Пельмени на день", { dayIndex: 1, meal: "dinner" });
    await addItem(owner, event, menu, "Борщ без справочника", { dayIndex: 1, meal: "lunch" });
    const doneCount = (s) =>
      s.page.$$eval("button", (list) => list.filter((b) => b.textContent.trim() === "Готово").length);
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/food`);
      await s.waitForText("Общий список покупок · куплено 1 из 2", "Цена", "35\u00a0BYN", "Список покупок на один день");
      await s.waitForText("Выберите день — появятся продукты для блюд меню в этот день");

      await s.page.select('select[aria-label="День"]', "2027-07-07");
      await s.waitForText("Фарш", "1,2 кг", "Сметана", "1 шт", "Список покупок на один день · 1 человек");
      await s.waitForText("Не удалось посчитать — нет в справочнике блюд: Борщ без справочника");
      await s.page.select('select[aria-label="День"]', "2027-07-06");
      await s.waitForText("В меню на этот день блюд нет");
      await s.waitForNoText("Фарш");

      // Режим изменения: «Готово» сверху и у каждого из четырёх блоков; цена видна и тут.
      await s.press("Изменить", "Алкоголь");
      await s.waitForText("Режим редактирования", "35\u00a0BYN");
      assert.equal(await doneCount(s), 5);
      await s.press("Готово", "Список покупок на один день");
      await s.waitForNoText("Режим редактирования");
      assert.equal(await doneCount(s), 0);
    });
    // Справочник общий — не мешаем другим тестам.
    assert.equal((await owner.del(`/api/dishes/${dish.json.id}`)).status, 200);
  });

  test("«Мои вещи»: после «Взять» — заголовок «Мои покупки» со счётчиком «Куплено»", async () => {
    const created = await createEvent(owner, { title: "Заголовки вещей" });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    const gear = (await blockOf(event, "equipment")).id;
    await addItem(owner, event, gear, "Спальник", { forEveryone: true });
    await addItem(owner, event, gear, "Газ", { itemMode: "buy", buyerUserId: ownerId });
    await addItem(owner, event, (await blockOf(event, "food")).id, "Хлеб", { buyerUserId: ownerId });
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/packing`);
      await s.waitForText("Мои покупки", "Упаковано 0 из 1", "Куплено 0 из 2");
      const text = await s.page.evaluate(() => document.querySelector("main")?.innerText ?? document.body.innerText);
      const at = (t) => text.indexOf(t);
      const order = ["Мои вещи\n", "Упаковано 0 из 1", "Взять", "Спальник", "Мои покупки", "Куплено 0 из 2", "Купить", "Газ", "Продукты", "Хлеб"];
      for (const t of order) assert.ok(at(t) >= 0, t);
      assert.deepEqual([...order].sort((a, b) => at(a) - at(b)), order);
      // Заголовок — того же вида, что «Мои вещи».
      const headings = await s.page.$$eval("h2", (list) => list.map((e) => [e.textContent, e.className]));
      const cls = (t) => headings.find(([text]) => text === t)?.[1];
      assert.ok(cls("Мои вещи"));
      assert.equal(cls("Мои покупки"), cls("Мои вещи"));
    });
  });

  test("длинный текст плавно обрезается, колонки не съезжают, у вещи — окно «Информация»", async () => {
    const created = await createEvent(owner, {
      title: "Длинные строки",
      datePlace: { startDate: "2027-01-22", startTime: "", endDate: "2027-01-23", endTime: "", place: "" },
    });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    const long = "Снегоходы на Вудъявр с инструктором, горячим чаем на вершине и фотографом на весь день";
    const act = await addItem(owner, event, (await blockOf(event, "activities")).id, long, { notes: long });
    assert.equal((await owner.post(`${event.url}/claims`, { blockItemId: act, claimType: "opt_in" })).status, 200);
    const gear = (await blockOf(event, "equipment")).id;
    await addItem(owner, event, gear, "Газовая горелка");
    const knives = await addItem(owner, event, gear, "Набор ножей", { notes: "в чехле" });
    assert.equal((await owner.post(`${event.url}/claims`, { blockItemId: knives, claimType: "bring" })).status, 200);
    await addItem(owner, event, gear, "Воск", { itemMode: "buy", buyerUserId: ownerId, bought: true, cost: 25 });
    const food = (await blockOf(event, "food")).id;
    await addItem(owner, event, food, `Говядина ${long}`, { cost: 1235.5, buyerUserId: ownerId });
    await addItem(owner, event, food, "Сыр");
    await addItem(owner, event, (await blockOf(event, "menu")).id, `Плов ${long}`, { dayIndex: 0, meal: "dinner" });
    // Обрезан ли текст и где начинается элемент с этим текстом.
    const faded = (s, text) =>
      s.page.evaluate((t) => [...document.querySelectorAll("[data-fade]")].some((e) => e.textContent.startsWith(t)), text);
    const left = (s, text) =>
      s.page.evaluate(
        (t) => [...document.querySelectorAll("span")].find((e) => e.textContent.trim() === t)?.getBoundingClientRect().left,
        text
      );
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/activities`);
      await s.waitForText("Ты идёшь", "Не пойду");
      assert.ok(await faded(s, "Снегоходы"), "длинное название обрезано");
      // «Ты идёшь» — в одну строку, как бы ни было длинно название.
      const pill = await s.rect(s.label("Ты идёшь"));
      assert.ok(pill.bottom - pill.top < 30, `высота отметки ${pill.bottom - pill.top}`);
      assert.equal(await faded(s, "Owner"), false, "короткий текст не трогаем");

      await s.open(`${event.page}/items`);
      await s.waitForText("Газовая горелка", "Набор ножей", "✓ куплено");
      // «Есть» и «Кто везёт» начинаются в одном месте во всех строках, какие бы ни были кнопки.
      const have = [await left(s, "0 из 1"), await left(s, "1 из 1")];
      assert.ok(have[0] > 0 && have[0] === have[1], `«Есть»: ${have}`);
      assert.equal(await left(s, "—"), await left(s, "Owner"));
      // Нажатие на строку — окно «Информация»; на кнопку «Беру» — нет.
      await s.press("Беру", "Газовая горелка");
      await s.waitForText("беру 1");
      assert.equal(await s.sees("Информация"), false);
      await s.click(s.label("Набор ножей"));
      await s.waitForText("Информация", "Примечания", "в чехле");
      await s.press("Закрыть");
      await s.waitForNoText("Информация");

      await s.open(`${event.page}/food`);
      await s.waitForText("Сыр", "1235.5\u00a0BYN");
      assert.ok(await faded(s, "Плов"), "длинное блюдо обрезано");
      assert.ok(await faded(s, "Говядина"), "длинная покупка обрезана");
      // «Кто покупает» — с одного места, хотя цены разной ширины.
      assert.equal(await left(s, "Owner"), await left(s, "никто"));
    });
  });

  test("строки перетаскиваются за ☰ и стрелками, порядок общий", async () => {
    const event = await annaTrip("Порядок покупок");
    const food = (await blockOf(event, "food")).id;
    for (const name of ["Мясо", "Хлеб", "Рис"]) await addItem(owner, event, food, name);
    const order = async (s) =>
      s.page.$$eval('[aria-label^="Перетащить"]', (list) => list.map((b) => b.getAttribute("aria-label")));
    await withScreen({ client: anna }, async (s) => {
      await s.open(`${event.page}/food`);
      await s.waitForText("Рис");
      await s.press("Изменить", "Алкоголь");
      // Мышью: «Рис» наверх.
      const handle = '[aria-label="Перетащить «Рис»"]';
      const from = await s.rect(handle);
      const top = await s.rect('[aria-label="Перетащить «Мясо»"]');
      const x = (from.left + from.right) / 2;
      await s.page.mouse.move(x, (from.top + from.bottom) / 2);
      await s.page.mouse.down();
      for (let y = from.top; y > top.top - 20; y -= 10) await s.page.mouse.move(x, y);
      await s.page.mouse.up();
      await waitFor("новый порядок", async () => (await names(event, "food")).join() === "Рис,Мясо,Хлеб");
      // Стрелкой: «Мясо» вниз.
      await s.page.focus('[aria-label="Перетащить «Мясо»"]');
      await s.page.keyboard.press("ArrowDown");
      await waitFor("порядок со стрелки", async () => (await names(event, "food")).join() === "Рис,Хлеб,Мясо");
    });
    // У владельца тот же порядок.
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/food`);
      await s.waitForText("Мясо");
      await s.press("Изменить", "Алкоголь");
      await waitFor("порядок на экране", async () =>
        (await order(s)).join() === ["Рис", "Хлеб", "Мясо"].map((n) => `Перетащить «${n}»`).join()
      );
    });
  });
});

describe("обновление без перезагрузки", () => {
  test("чужая покупка появляется в «Деньгах» сама", async () => {
    const event = await trip("Обновление");
    const block = await addBlock(owner, event, "custom");
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/money`);
      await s.waitForText("Потрачено всего\n0");
      // Сразу после открытия, до первого опроса: такое изменение тоже нельзя пропустить.
      await addItem(owner, event, block, "Лодка", { cost: 40, buyerUserId: ownerId });
      await waitFor("новая сумма", () => s.sees("Потрачено всего\n40"), 20_000);
      await s.waitForText("Лодка", "Гоша → Owner");
      // И следующее, когда страница уже обновлялась.
      await addItem(owner, event, block, "Весло", { cost: 20, buyerUserId: ownerId });
      await waitFor("вторая сумма", () => s.sees("Потрачено всего\n60"), 20_000);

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

  test("в опроснике и «Вещах» чужие изменения тоже появляются сами", async () => {
    const event = await trip("Обновление везде");
    const { blocks } = (await owner.get(event.url)).json;
    const block = blocks.find((b) => b.type === "equipment").id;
    for (const page of ["survey", "items"]) {
      await withScreen({ client: gosha }, async (s) => {
        await s.open(`${event.page}/${page}`);
        await s.waitForText(page === "survey" ? "Материалы и оснастка" : "Вещи");
        await addItem(owner, event, block, `Вещь для ${page}`, { itemMode: "bring" });
        await waitFor("новая вещь", () => s.sees(`Вещь для ${page}`), 20_000);
      });
    }
  });

  test("чужое удаление тоже видно без перезагрузки страницы", async () => {
    const event = await trip("Удаление");
    const { blocks } = (await owner.get(event.url)).json;
    const block = blocks.find((b) => b.type === "equipment").id;
    const old = await addItem(owner, event, block, "Старая вещь", { itemMode: "bring" });
    await addItem(owner, event, block, "Новая вещь", { itemMode: "bring" });
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/items`);
      await s.waitForText("Старая вещь");
      const gone = await owner.del(`${event.url}/blocks/${block}/items?itemId=${old}`);
      assert.equal(gone.status, 200);
      await waitFor("пропала вещь", async () => !(await s.sees("Старая вещь")), 20_000);
      assert.ok(await s.sees("Новая вещь"));
    });
  });
});

describe("страница тусовки", () => {
  const SECTIONS = [
    "Обзор", "Мои вещи", "Участники", "Даты", "Транспорт", "Ночлег",
    "Вещи", "Еда и покупки", "Активности", "Деньги", "Заметки",
  ];
  const sectionNav = "nav[aria-label='Разделы']";

  test("разделы переключаются, неизвестный раздел — 404", async () => {
    const event = await trip("Разделы");
    await withScreen({ client: gosha }, async (s) => {
      await s.open(event.page);
      await s.waitForPath(`${event.page}/overview`);
      await s.waitForText("Разделы", ...SECTIONS.slice(1));
      const links = await s.page.$$eval(`${sectionNav} a`, (list) =>
        list.map((a) => [a.innerText.trim(), new URL(a.href).pathname])
      );
      assert.deepEqual(
        links.map(([label]) => label),
        SECTIONS
      );
      await s.click(`${sectionNav} a[href$='/dates']`);
      await s.waitForPath(`${event.page}/dates`);
      await s.waitForText("Даты ещё не заданы");
      assert.equal(await s.page.$eval(`${sectionNav} [aria-current=page]`, (a) => a.innerText), "Даты");
      await s.click(`${sectionNav} a[href$='/money']`);
      await s.waitForPath(`${event.page}/money`);
      await s.waitForText("Потрачено всего", "Расходы · 0");
      await s.press("Событие");
      await s.waitForPath(`${event.page}/overview`);
    });
    await withScreen({ client: gosha }, async (s) => {
      s.allowServerErrors = true;
      const res = await s.page.goto(`${s.base}${event.page}/nope`);
      assert.equal(res.status(), 404);
    });
  });

  test("сбой при загрузке тусовки: сообщение и «Повторить»", async () => {
    const event = await trip("Сбой загрузки");
    await withScreen({ client: gosha }, async (s) => {
      s.allowServerErrors = true;
      let failing = true;
      await s.page.setRequestInterception(true);
      s.page.on("request", (r) =>
        failing && r.url().endsWith(event.url) ? r.respond({ status: 500, body: "сбой" }) : r.continue()
      );
      await s.open(`${event.page}/overview`);
      await s.waitForText("Не удалось загрузить тусовку");
      failing = false;
      await s.press("Повторить");
      await s.waitForText("Сбой загрузки", "Номер тусовки");
      await s.waitForNoText("Не удалось загрузить тусовку");
    });
  });

  test("на телефоне полоса разделов листается к открытому разделу", async () => {
    const event = await trip("Разделы на телефоне");
    await withScreen({ client: gosha, phone: true }, async (s) => {
      await s.open(`${event.page}/notes`);
      await s.waitForText("Заметки на будущее");
      const nav = await s.rect(sectionNav);
      const active = await s.rect(`${sectionNav} [aria-current=page]`);
      assert.ok(active.right <= nav.right + 1 && active.left >= nav.left - 1, "«Заметки» за краем экрана");
      const page = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(page, 0, "страница шире экрана");
    });
  });

  test("«Я перевёл» отмечает перевод и уменьшает долг", async () => {
    const event = await trip("Деньги");
    const { blocks } = (await owner.get(event.url)).json;
    const food = blocks.find((b) => b.type === "food").id;
    await addItem(owner, event, food, "Гречка", { cost: 300, buyerUserId: ownerId });
    await withScreen({ client: gosha }, async (s) => {
      s.page.on("dialog", (d) => d.accept());
      await s.open(`${event.page}/money`);
      await s.waitForText("Потрачено всего", "Гоша → Owner", "Гречка", "платил Owner");
      await s.press("Я перевёл");
      await s.waitForText("✓ переведено", "все переведены");
      const { transfers } = (await gosha.get(event.url)).json;
      assert.deepEqual(transfers.map((t) => [t.toUserId, t.amount]), [[ownerId, 150]]);
      await s.press("✓ переведено");
      await s.waitForText("Я перевёл");
      assert.deepEqual((await gosha.get(event.url)).json.transfers, []);
    });
  });

  test("цена активности делится на записавшихся", async () => {
    const event = await trip("Активность");
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/activities`);
      await s.press("Изменить");
      await s.press("Добавить");
      await s.waitForText("Новая активность", "Кто покупал");
      await s.fill(s.hinted("Рафтинг на порогах"), "Рафтинг");
      await s.fill('input[aria-label="Цена"]', "90");
      await s.page.select('select[aria-label="Кто покупал"]', ownerId);
      await s.press("Добавить", "Новая активность");
      await s.waitForNoText("Новая активность");
      await s.waitForText("90\u00a0BYN, платил Owner");
      await s.press("Готово");
      await s.press("Я участвую");
      await s.waitForText("Ты идёшь", "90\u00a0BYN с человека");
      // Гоша записался — цена делится на двоих.
      const { blocks } = (await owner.get(event.url)).json;
      const [item] = blocks.find((b) => b.type === "activities").items;
      assert.deepEqual(JSON.parse(item.data), { cost: 90, buyerUserId: ownerId, buyerName: "Owner" });
      const claim = { blockItemId: item.id, claimType: "opt_in" };
      assert.equal((await gosha.post(`${event.url}/claims`, claim)).status, 200);
      await waitFor("цена на двоих", () => s.sees("45\u00a0BYN с человека"), 20_000);
    });
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/money`);
      await s.waitForText("Рафтинг", "делим на 2 участников", "Гоша → Owner");
    });
  });

  test("транспорт: переезд с ценой и «Добавить обратный»", async () => {
    // Присоединяется Аня: у Гоши в этих тестах уже почти исчерпан лимит присоединений.
    const created = await createEvent(owner, { title: "Туда-обратно" });
    assert.equal((await anna.post("/api/events/join", { code: created.code })).status, 201);
    await visited(created, owner, anna);
    const event = { ...created, page: `/event/${created.id}` };
    const legs = async () =>
      Object.fromEntries(
        (await owner.get(event.url)).json.blocks
          .find((b) => b.type === "transport")
          .items.map((i) => [i.name, { id: i.id, ...JSON.parse(i.data) }])
      );
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/transport`);
      await s.press("Изменить");
      await s.press("Добавить");
      await s.waitForText("Новый транспорт", "Самолёт", "Откуда", "Куда", "День выезда", "делится поровну на тех, кто едет");
      assert.ok(!(await s.sees("Сумма за бензин")));
      assert.ok(!(await s.has("Добавить обратный")));
      await s.fill(s.hinted("Toyota Hilux"), "Хайлюкс");
      await s.fill(s.hinted("Минск"), "Минск");
      await s.fill(s.hinted("Вильнюс"), "Нарочь");
      // Без дня выезда не сохраняется.
      await s.press("Добавить", "Новый транспорт");
      await s.waitForText("Укажите день выезда");
      await s.fill('input[aria-label="День выезда"]', "2027-07-01");
      await s.fill('input[aria-label="Время выезда"]', "07:00");
      await s.fill('input[aria-label="Цена"]', "90");
      await s.page.select('select[aria-label="Кто заплатил"]', ownerId);
      await s.press("Добавить", "Новый транспорт");
      await s.waitForNoText("Новый транспорт");
      await s.waitForText("Переезды · 1", "Машина · Минск → Нарочь");

      // «Добавить обратный» — у сохранённого переезда: откуда и куда меняются местами.
      await s.press("Изменить", "Хайлюкс");
      await s.press("Добавить обратный");
      await s.waitForText("Новый транспорт");
      assert.equal(await s.value(s.hinted("Минск")), "Нарочь");
      assert.equal(await s.value(s.hinted("Вильнюс")), "Минск");
      assert.equal(await s.value('input[aria-label="День выезда"]'), "");
      assert.equal(await s.value('input[aria-label="Цена"]'), "");
      await s.fill(s.hinted("Toyota Hilux"), "Обратный рейс");
      await s.fill('input[aria-label="День выезда"]', "2027-07-08");
      await s.fill('input[aria-label="Цена"]', "60");
      await s.page.select('select[aria-label="Кто заплатил"]', ownerId);
      await s.press("Добавить", "Новый транспорт");
      await s.waitForNoText("Новый транспорт");
      await s.waitForText("Переезды · 2");

      const saved = await legs();
      const { id: there, ...thereData } = saved["Хайлюкс"];
      assert.deepEqual(thereData, {
        transportType: "car",
        startPlace: "Минск",
        toPlace: "Нарочь",
        departureDate: "2027-07-01",
        startTime: "07:00",
        cost: 90,
        buyerUserId: ownerId,
        buyerName: "Owner",
      });
      const { id: back, ...backData } = saved["Обратный рейс"];
      assert.deepEqual(backData, {
        transportType: "car",
        startPlace: "Нарочь",
        toPlace: "Минск",
        departureDate: "2027-07-08",
        cost: 60,
        buyerUserId: ownerId,
        buyerName: "Owner",
      });
      // Аня едет только туда.
      assert.equal((await anna.post(`${event.url}/claims`, { blockItemId: there, claimType: "book_seat" })).status, 200);

      await s.press("Готово");
      await waitFor("Аня едет туда", () => s.sees("Хайлюкс\nМашина\n1/4"), 20_000);
      await s.waitForText("Маршрут\nМинск → Нарочь", "Цена\n90\u00a0BYN, заплатил Owner · 90\u00a0BYN с человека");
      // Разные дни — в оба переезда можно.
      await s.press("Поеду", "Хайлюкс");
      await s.waitForText("Хайлюкс\nМашина\n2/4");
      await s.press("Поеду", "Обратный рейс");
      await s.waitForText("Обратный рейс\nМашина\n1/4");
      const ids = Object.values(await legs()).map((l) => l.id);
      assert.deepEqual(ids.sort(), [there, back].sort());
    });
    await withScreen({ client: anna }, async (s) => {
      // Туда 90 на Owner и Аню, обратно 60 — только Owner.
      await s.open(`${event.page}/money`);
      await s.waitForText("Хайлюкс", "Обратный рейс", "Аня → Owner");
      await s.waitForText("45");
    });
  });

  test("номер видят все, доступ меняет только организатор", async () => {
    const event = await trip("Доступ");
    const code = `${event.code.slice(0, 3)} ${event.code.slice(3)}`;
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForText("Номер тусовки", code, "Скопировать ссылку");
      // У номера кнопки «Скопировать» нет, самой ссылки на странице — тоже.
      assert.ok(!(await s.has("Скопировать")));
      assert.equal(await s.sees("t.me/"), false);
      assert.ok(!(await s.has("С паролем")));
      assert.ok(!(await s.has("Сохранить")));
    });
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForText(code);
      await s.press("С паролем");
      await s.press("Сохранить");
      await s.waitForText("Пароль — минимум 4 символа");
      await s.fill(s.hinted("Пароль"), "сосна");
      await s.press("Сохранить");
      await s.waitForText("Сохранено");
      assert.equal((await owner.get(event.url)).json.hasPassword, true);
      await s.press("Открытый");
      await s.press("Сохранить");
      await waitFor("тусовка открыта", async () => !(await owner.get(event.url)).json.hasPassword);
    });
  });

  test("описание меняется в шапке тусовки", async () => {
    const event = await trip("Описание");
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.press("Добавить описание");
      await s.fill("textarea", "Берём байдарки");
      await s.press("Сохранить");
      await s.waitForText("Берём байдарки");
      assert.equal((await owner.get(event.url)).json.description, "Берём байдарки");
    });
  });

  test("обзор собирает мои данные из разделов и обновляется сам", async () => {
    const event = await trip("Обзор");
    const goshaId = (await gosha.me()).userId;
    await addBlock(owner, event, "date_place", DATES);
    const transport = await addBlock(owner, event, "transport");
    const car = await addItem(owner, event, transport, "Нива", {
      transportType: "car",
      totalSeats: 4,
      buyerUserId: ownerId,
    });
    const tents = await addBlock(owner, event, "tent");
    const tent = await addItem(owner, event, tents, "Шатёр", { totalSeats: 3 });
    const gear = await addBlock(owner, event, "equipment");
    const pot = await addItem(owner, event, gear, "Котелок", { itemMode: "bring", quantity: "2 шт" });
    await addItem(owner, event, gear, "Топор", { itemMode: "bring" });
    await addItem(owner, event, gear, "Газ", { itemMode: "buy", buyerUserId: goshaId });
    const food = await addBlock(owner, event, "food");
    await addItem(owner, event, food, "Хлеб", { cost: 12, buyerUserId: goshaId, quantity: "2 батона" });
    for (const [blockItemId, claimType] of [[car, "book_seat"], [tent, "book_spot"], [pot, "bring"]]) {
      assert.equal((await gosha.post(`${event.url}/claims`, { blockItemId, claimType })).status, 200);
    }

    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForText("Ты едешь 5–8 декабря", "Еду");
      const tiles = await s.page.$$eval("section a[href]", (list) =>
        list.map((a) => [new URL(a.href).pathname.split("/").pop(), a.innerText.split("\n")])
      );
      assert.deepEqual(tiles, [
        ["transport", ["Транспорт", "Нива"]],
        ["lodging", ["Ночлег", "Шатёр"]],
        ["items", ["Везу", "1 вещь"]],
        ["money", ["Должны", "+6\u00a0BYN"]],
      ]);
      const groups = await s.page.$$eval("main h3", (list) =>
        list.map((h) => [
          h.innerText,
          [...h.nextElementSibling.children].map((row) => row.innerText.split("\n")),
        ])
      );
      assert.deepEqual(groups, [
        ["Дорога", [["Еду на", "Нива"], ["С тобой едут", "пока никого · 1 из 4 мест"]]],
        ["Ночлег", [["Шатёр", "1 из 3 мест"]]],
        ["Расходы", [["Газ", "Вещи"], ["Хлеб · 2 батона", "Еда и продукты", "12\u00a0BYN"]]],
        ["Деньги", [["Owner → тебе", "ждём", "6\u00a0BYN"], ["Оплачено тобой", "12\u00a0BYN"], ["Твоя доля расходов", "6\u00a0BYN"]]],
      ]);

      await addItem(owner, event, food, "Сыр", { cost: 8, buyerUserId: goshaId });
      await waitFor("новая покупка", () => s.sees("Сыр"), 20_000);
      await s.waitForText("Owner → тебе\nждём\n10\u00a0BYN");
    });

    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/overview`);
      // Мой долг — с кнопкой «Перевёл» вместо «ждём»; нажатие отмечает перевод, как «Я перевёл» в «Деньгах».
      await s.waitForText("Должен\n−10\u00a0BYN", "Ты → Гоша\nПеревёл\n10\u00a0BYN");
      await s.press("Перевёл");
      await s.waitForText("Баланс\n0", "Ты → Гоша\n✓ переведено\n10\u00a0BYN");
      const transfers = (await owner.get(event.url)).json.transfers;
      assert.deepEqual(
        transfers.map((tr) => [tr.fromUserId, tr.toUserId, tr.amount]),
        [[ownerId, goshaId, 10]]
      );
    });
  });

  test("ⓘ у ссылки-приглашения: подсказки — в окне, а не на странице", async () => {
    const event = await annaTrip("Ссылка");
    await withScreen({ client: owner, phone: true }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForText("Скопировать ссылку");
      assert.equal(await s.sees("Одно нажатие в Telegram"), false);
      assert.equal(await s.sees("Общий чат"), false);
      // ⓘ — справа от «Скопировать ссылку», в той же строке; кнопка — сразу под номером,
      // подписи «Ссылка-приглашение» на странице нет (она — заголовок окна).
      const info = await s.rect('button[aria-label="Подробнее"]');
      const copy = await s.rect(s.control("Скопировать ссылку"));
      const number = await s.rect(s.label(`${event.code.slice(0, 3)} ${event.code.slice(3)}`));
      assert.ok(copy.right <= info.left && info.top < copy.bottom && copy.top < info.bottom, JSON.stringify({ info, copy }));
      assert.ok(Math.abs(copy.left - number.left) < 2 && copy.top >= number.bottom, JSON.stringify({ number, copy }));
      assert.equal(await s.sees("Ссылка-приглашение"), false);
      await s.click('button[aria-label="Подробнее"]');
      await s.waitForText(
        "Ссылка-приглашение",
        "Одно нажатие в Telegram, и друг в тусовке. Без SMS и регистрации",
        `Общий чат: добавьте @test_bot в чат компании и отправьте там /link ${event.code}`
      );
      await s.press("Закрыть");
      await s.waitForNoText("Одно нажатие в Telegram");
    });
  });

  test("верх «Обзора»: «Приглашение» и «Настройки» рядом, «Про меня» — отдельной карточкой", async () => {
    // Аню зовём по @username, а не по номеру: её лимит присоединений почти выбран.
    const created = await createEvent(owner, { title: "Две карточки" });
    assert.equal((await owner.post(`${created.url}/invites`, { username: "anna_test" })).status, 200);
    await visited(created, owner, anna);
    const event = { ...created, page: `/event/${created.id}` };
    const card = (name) => s.rect(`[data-card=${name}]`);
    let s;
    for (const phone of [false, true]) {
      await withScreen({ client: owner, phone }, async (screen) => {
        s = screen;
        await s.open(`${event.page}/overview`);
        await s.waitForText("Скопировать ссылку", "Валюта", "Доступ", "Ты едешь");
        const [invite, settings, me] = [await card("invite"), await card("settings"), await card("me")];
        if (phone) {
          // Узкий экран: друг под другом, приглашение сверху.
          assert.ok(invite.bottom <= settings.top && settings.bottom <= me.top, JSON.stringify({ invite, settings, me }));
          assert.equal(invite.left, settings.left);
        } else {
          // Рядом, одной высоты, «Про меня» — под ними во всю ширину.
          assert.ok(invite.right <= settings.left && invite.top === settings.top, JSON.stringify({ invite, settings }));
          assert.equal(invite.bottom, settings.bottom);
          assert.ok(me.top >= invite.bottom && me.left === invite.left && me.right === settings.right, JSON.stringify(me));
        }
        // Валюта — первой строкой, под ней доступ, «Сохранить» — ниже доступа, справа.
        const currency = await s.rect(s.label("Валюта"));
        const access = await s.rect(s.label("Доступ"));
        const save = await s.rect(s.control("Сохранить"));
        assert.ok(currency.bottom <= access.top && access.bottom <= save.top, JSON.stringify({ currency, access, save }));
        assert.ok(settings.right - save.right < 24, JSON.stringify({ settings, save }));
      });
    }

    await withScreen({ client: owner }, async (screen) => {
      s = screen;
      await s.open(`${event.page}/overview`);
      await s.waitForText("Доступ");
      assert.equal(await s.page.$eval(s.control("Сохранить"), (b) => b.disabled), true);
      await s.press("С паролем");
      await s.fill(s.hinted("Пароль"), "сосна");
      const field = await s.rect(s.hinted("Пароль"));
      const save = await s.rect(s.control("Сохранить"));
      const settings = await card("settings");
      assert.ok(field.bottom <= save.top && settings.right - field.right < 24, JSON.stringify({ field, save }));
      await waitFor("«Сохранить» активна", async () =>
        !(await s.page.$eval(s.control("Сохранить"), (b) => b.disabled))
      );
      await s.press("Сохранить");
      await s.waitForText("Сохранено");
      const status = await s.rect(s.label("Сохранено"));
      assert.ok(status.top >= (await s.rect(s.control("Сохранить"))).bottom, JSON.stringify(status));
    });

    // Участник: только «Приглашение», во всю ширину.
    await withScreen({ client: anna }, async (screen) => {
      s = screen;
      await s.open(`${event.page}/overview`);
      await s.waitForText("Скопировать ссылку", "Ждём твой ответ");
      assert.equal(await s.page.$("[data-card=settings]"), null);
      const [invite, me] = [await card("invite"), await card("me")];
      assert.ok(invite.left === me.left && invite.right === me.right, JSON.stringify({ invite, me }));
    });

    // Архив: строки «Валюта» нет, доступ остаётся.
    const db = createClient({ url: `file:${app.dbPath}` });
    try {
      await db.execute({ sql: `UPDATE "Event" SET archivedAt = ? WHERE id = ?`, args: [new Date().toISOString(), event.id] });
    } finally {
      db.close();
    }
    await withScreen({ client: owner }, async (screen) => {
      s = screen;
      await s.open(`${event.page}/overview`);
      await s.waitForText("Доступ", "Скопировать ссылку");
      assert.equal(await s.sees("Валюта"), false);
    });
  });

  test("полоса разделов: стрелка с той стороны, где есть ещё разделы", async () => {
    const event = await annaTrip("Стрелки");
    await withScreen({ client: owner, phone: true }, async (s) => {
      await s.open(`${event.page}/overview`);
      const arrows = () =>
        s.page.$$eval("[data-nav-more]", (list) => list.map((b) => b.dataset.navMore));
      await waitFor("стрелка вправо", async () => (await arrows()).join() === "right");
      const scrollLeft = () => s.page.$eval("nav[aria-label=Разделы]", (n) => n.scrollLeft);
      await s.click("[data-nav-more=right]");
      await waitFor("полоса пролистана", async () => (await scrollLeft()) > 0);
      await waitFor("стрелки с обеих сторон", async () => (await arrows()).join() === "left,right");
      await s.page.$eval("nav[aria-label=Разделы]", (n) => n.scrollTo({ left: n.scrollWidth }));
      await waitFor("в конце — только стрелка влево", async () => (await arrows()).join() === "left");
    });
  });

  test("валюта: выбирается в «Новой тусовке», организатор меняет её в «Обзоре», суммы — с кодом", async () => {
    const pressed = (s) => s.page.$eval('[role="group"][aria-label="Валюта"] [aria-pressed="true"]', (b) => b.textContent);
    await withScreen({ client: owner }, async (s) => {
      await s.open();
      await s.press("Создать тусовку");
      await s.fill(s.input("Название"), "Сплав в долларах");
      assert.equal(await pressed(s), "BYN");
      await s.press("USD");
      await s.press("Создать");
      await waitFor("опросник тусовки", () => /^\/event\/[^/]+\/survey$/.test(s.path()));
      assert.equal((await owner.get(`/api/events/${s.path().split("/")[2]}`)).json.currency, "USD");
    });

    const event = await annaTrip("Валюта");
    const food = (await owner.get(event.url)).json.blocks.find((b) => b.type === "food").id;
    await addItem(owner, event, food, "Хлеб", { cost: 30, buyerUserId: ownerId });
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForText("Должны\n+15\u00a0BYN");
      assert.equal(await pressed(s), "BYN");
      await s.press("CHF");
      await s.waitForText("Должны\n+15\u00a0CHF", "Оплачено тобой\n30\u00a0CHF");
      await s.open(`${event.page}/money`);
      await s.waitForText("30\u00a0CHF", "15\u00a0CHF");
    });
    await withScreen({ client: anna }, async (s) => {
      await s.open(`${event.page}/overview`);
      await s.waitForText("Должен\n−15\u00a0CHF", "Ты → Owner\nПеревёл\n15\u00a0CHF");
      assert.equal(await s.page.$('[role="group"][aria-label="Валюта"]'), null);
      // Поле цены — с кодом валюты справа.
      await s.open(`${event.page}/food`);
      await s.waitForText("Хлеб");
      await s.press("Изменить", "Общий список покупок");
      await s.click(s.label("Хлеб"));
      await s.page.waitForSelector('input[aria-label="Цена"]');
      const suffix = await s.page.$eval('input[aria-label="Цена"]', (i) => i.nextElementSibling?.textContent);
      assert.equal(suffix, "CHF");
    });
  });
});

describe("ночлег", () => {
  const lodgingOf = async (event) =>
    Object.fromEntries(
      (await owner.get(event.url)).json.blocks.find((b) => b.type === "tent").items.map((i) => [i.name, JSON.parse(i.data)])
    );

  test("тип, цена, заселение и выселение; группы по типам и фильтр «Даты»", async () => {
    const created = await createEvent(owner, { title: "Ночлеги" });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    const tentBlock = (await owner.get(event.url)).json.blocks.find((b) => b.type === "tent").id;
    await addItem(owner, event, tentBlock, "Шатёр", { totalSeats: 3 });

    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/lodging`);
      await s.press("Изменить");
      await s.press("Добавить");
      await s.waitForText("Новый ночлег", "Тип ночлега", "Цена делится поровну на тех, кто здесь живёт");
      assert.ok(!(await s.sees("Новая палатка")));
      // Порядок полей: Название, Тип ночлега, Мест, Цена, Кто заплатил, Заселение…, Выселение…
      const text = await s.text();
      const order = ["Название", "Тип ночлега", "Мест", "Цена", "Кто заплатил", "Заселение", "Время заселения", "Выселение", "Время выселения"];
      const at = order.map((l) => text.indexOf(l, text.indexOf("Новый ночлег")));
      assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), JSON.stringify(at));

      await s.fill(s.hinted("Палатка Стаса"), "Ibis");
      await s.press("Отель");
      await s.fill('input[aria-label="Мест"]', "2");
      await s.fill('input[aria-label="Цена"]', "100");
      await s.page.select('select[aria-label="Кто заплатил"]', ownerId);
      await s.fill('input[aria-label="Заселение"]', "2027-07-08");
      await s.fill('input[aria-label="Время заселения"]', "15:00");
      await s.fill('input[aria-label="Выселение"]', "2027-07-10");
      await s.fill('input[aria-label="Время выселения"]', "11:00");
      await s.press("Добавить", "Новый ночлег");
      await s.waitForNoText("Новый ночлег");

      // Выселение раньше заселения — ошибка, ничего не сохраняется.
      await s.press("Добавить");
      await s.fill(s.hinted("Палатка Стаса"), "Ошибка");
      await s.fill('input[aria-label="Заселение"]', "2027-07-09");
      await s.fill('input[aria-label="Выселение"]', "2027-07-08");
      await s.press("Добавить", "Новый ночлег");
      await s.waitForText("Выселение раньше заселения");
      await s.press("Отмена");
      await s.waitForNoText("Новый ночлег");

      await s.press("Добавить");
      await s.fill(s.hinted("Палатка Стаса"), "Студия");
      await s.press("Апартаменты");
      await s.fill('input[aria-label="Мест"]', "2");
      await s.fill('input[aria-label="Заселение"]', "2027-07-06");
      await s.fill('input[aria-label="Выселение"]', "2027-07-08");
      await s.press("Добавить", "Новый ночлег");
      await s.waitForNoText("Новый ночлег");
      await s.waitForText("Отели · 1 · 2 места", "Апартаменты · 1 · 2 места", "Палатки · 1 · 3 места", "8–10 июля");

      const saved = await lodgingOf(event);
      assert.deepEqual(saved.Ibis, {
        kind: "hotel",
        totalSeats: 2,
        cost: 100,
        buyerUserId: ownerId,
        buyerName: "Owner",
        checkInDate: "2027-07-08",
        checkInTime: "15:00",
        checkOutDate: "2027-07-10",
        checkOutTime: "11:00",
      });
      assert.deepEqual(saved["Студия"], {
        kind: "apartment",
        totalSeats: 2,
        checkInDate: "2027-07-06",
        checkOutDate: "2027-07-08",
      });
      assert.ok(!("Ошибка" in saved));

      await s.press("Готово");
      await s.waitForText("Палатки · 1", "Отели · 1", "Апартаменты · 1", "Даты:");
      // По периодам проживания (по дате заселения, без дат — в конце), внутри — по типам.
      const headings = await s.page.$$eval("main h3", (list) => list.map((h) => h.innerText));
      assert.deepEqual(headings, ["6–8 июля", "Апартаменты · 1", "8–10 июля", "Отели · 1", "Без дат", "Палатки · 1"]);
      await s.waitForText("Заселение\n8 июля, 15:00", "Выселение\n10 июля, 11:00", "Цена\n100\u00a0BYN, заплатил Owner");

      const options = await s.page.$$eval('select[aria-label="Даты"] option', (list) => list.map((o) => o.textContent));
      assert.deepEqual(options, ["Все даты", "6–8 июля", "8–10 июля"]);
      await s.page.select('select[aria-label="Даты"]', "2027-07-08~2027-07-10");
      await s.waitForNoText("Студия");
      assert.ok(!(await s.sees("Шатёр")) && !(await s.sees("Палатки · ")) && !(await s.sees("Без дат")));
      await s.waitForText("Ibis", "Отели · 1");
      await s.page.select('select[aria-label="Даты"]', "");
      await s.waitForText("Студия", "Шатёр");
    });
  });

  test("«Живу» и «Не живу» без режима изменения; на одни ночи — один ночлег, и в опроснике тоже", async () => {
    const created = await createEvent(owner, { title: "Где живём" });
    await visited(created, owner);
    const event = { ...created, page: `/event/${created.id}` };
    const tentBlock = (await owner.get(event.url)).json.blocks.find((b) => b.type === "tent").id;
    const hotel = (name, checkInDate, checkOutDate) =>
      addItem(owner, event, tentBlock, name, { kind: "hotel", totalSeats: 2, checkInDate, checkOutDate });
    const paris = await hotel("Париж", "2027-07-06", "2027-07-08");
    await hotel("Берлин", "2027-07-08", "2027-07-10");
    await addItem(owner, event, tentBlock, "Шатёр", { totalSeats: 3 });
    const stays = async () =>
      (await owner.get(event.url)).json.blocks
        .find((b) => b.id === tentBlock)
        .items.filter((i) => i.claims.some((c) => c.claimType === "book_spot"))
        .map((i) => i.name)
        .sort();
    const hint = "Ты живёшь: «Париж». На те же ночи в другое место — сначала нажми там «Не живу».";

    await withScreen({ client: owner }, async (s) => {
      const disabled = (inside) => s.page.$eval(s.control("Живу", inside), (b) => b.disabled);
      await s.open(`${event.page}/lodging`);
      await s.waitForText("Париж", "Живут\nпока никто");
      await s.press("Живу", "Париж");
      await waitFor("живу в Париже", async () => (await stays()).join() === "Париж");
      await s.waitForText("Не живу", hint, "Живут\nOwner", "1/2");
      // Шатёр без дат — на все ночи, в том числе парижские; Берлин начинается в день выселения.
      assert.equal(await disabled("Шатёр"), true);
      assert.equal(await disabled("Берлин"), false);
      await s.press("Живу", "Берлин");
      await waitFor("живу и в Берлине", async () => (await stays()).join() === "Берлин,Париж");
      await s.waitForText("Ты живёшь: «Париж», «Берлин»");
      await s.press("Не живу", "Берлин");
      await waitFor("выселился из Берлина", async () => (await stays()).join() === "Париж");
      await s.waitForText(hint);
      await s.press("Не живу", "Париж");
      await waitFor("выселился", async () => (await stays()).length === 0);
      await waitFor("шатёр снова доступен", async () => !(await disabled("Шатёр")));
      assert.ok(!(await s.sees("Ты живёшь")));
    });

    // Опросник: живу в Париже — у Шатра «Занять» нет, у Берлина есть.
    assert.equal((await owner.post(`${event.url}/claims`, { blockItemId: paris, claimType: "book_spot" })).status, 200);
    await withScreen({ client: owner }, async (s) => {
      await s.open(`${event.page}/survey`);
      await s.waitForText("Париж", "Берлин", "Шатёр");
      assert.ok(await s.has("Отменить", "Париж"));
      assert.ok(await s.has("Занять", "Берлин"));
      // «Занять» только одна — у Берлина.
      assert.equal((await s.page.$$(s.control("Занять"))).length, 1);
    });
  });
});

describe("шаблоны в тусовке", () => {
  const modal = ".fixed.inset-0";
  const submit = `${modal} button[type=submit]`;
  const closed = (s) => waitFor("закрытие окна", async () => !(await s.page.$(modal)));
  // Строка выбора шаблона: название и серая подпись в одной кнопке.
  const choice = (name) =>
    `::-p-xpath(//div[contains(@class,"inset-0")]//button[starts-with(normalize-space(), ${JSON.stringify(name)})])`;
  const itemsOf = async (event, type) =>
    (await owner.get(event.url)).json.blocks
      .find((b) => b.type === type)
      .items.map((i) => [i.name, JSON.parse(i.data)]);

  test("место шаблона события подставляется в «Новую тусовку», тип в шапке не меняется", async () => {
    const hills = await owner.post("/api/event-templates", { name: "Горы", place: "Хибины", equipmentItems: [] });
    assert.equal(hills.status, 201, hills.text);
    let lake;
    await withScreen({ client: owner }, async (s) => {
      await s.open();
      await s.press("Шаблоны");
      await s.press("Изменить");
      await s.press("Добавить");
      await s.waitForText("Новый шаблон события");
      // «Место» — сразу после названия, необязательное.
      assert.deepEqual(
        await s.page.$$eval(`${modal} input`, (list) => list.slice(0, 2).map((e) => e.placeholder)),
        ["Например: Шашлыки", "необязательно"]
      );
      await s.fill(s.hinted("Например: Шашлыки"), "Озеро");
      await s.fill(`${modal} input[aria-label="Место"]`, "Вуокса");
      await s.press("Сохранить");
      await closed(s);
      await s.waitForText("Озеро");
      lake = (await owner.get("/api/event-templates")).json.find((x) => x.name === "Озеро");
      assert.equal(lake.place, "Вуокса");
      await s.press("Изменить", "Озеро");
      assert.equal(await s.value(`${modal} input[aria-label="Место"]`), "Вуокса");
      await s.press("Отмена");
      await closed(s);

      await s.open();
      await s.press("Создать тусовку");
      await s.fill(s.input("Название"), "Из шаблона");
      const place = () => s.value(s.input("Место"));
      await waitFor("шаблоны в списке", async () => (await s.page.$$("select option")).length >= 3);
      await s.page.select("select", lake.id);
      assert.equal(await place(), "Вуокса");
      // Нетронутое место меняется вместе с шаблоном.
      await s.page.select("select", hills.json.id);
      assert.equal(await place(), "Хибины");
      await s.page.select("select", "");
      assert.equal(await place(), "");
      // Своё место шаблон не затирает.
      await s.fill(s.input("Место"), "Карелия");
      await s.page.select("select", lake.id);
      assert.equal(await place(), "Карелия");
      await s.press("Создать");
      await waitFor("опросник тусовки", () => /^\/event\/[^/]+\/survey$/.test(s.path()));
      const id = s.path().split("/")[2];
      const event = (await owner.get(`/api/events/${id}`)).json;
      assert.equal(event.eventTypeId, lake.id);
      assert.equal(JSON.parse(event.blocks.find((b) => b.type === "date_place").config).place, "Карелия");

      // В шапке тусовки типа больше нет.
      await s.open(`/event/${id}/overview`);
      await s.waitForText("Из шаблона");
      assert.ok(!(await s.sees("Тип тусовки")));
      assert.ok(!(await s.has("Озеро")));
    });
    for (const id of [lake.id, hills.json.id]) {
      assert.equal((await owner.del(`/api/event-templates/${id}`)).status, 200);
    }
  });

  test("«Из шаблона» в транспорте, ночлеге и активностях", async () => {
    const event = await trip("Шаблоны внутри");
    // Пустой справочник — кнопки нет.
    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/transport`);
      await s.press("Изменить");
      await s.waitForText("Режим редактирования");
      await sleep(500);
      assert.ok(!(await s.has("Из шаблона")));
    });

    const post = async (url, body) => [url, await owner.post(url, body)];
    const created = [
      await post("/api/transport-templates", { kind: "car", name: "Шкода Пети", seats: 4, notes: "Багажник" }),
      await post("/api/transport-templates", { kind: "other", name: "Электричка", notes: "С Финляндского" }),
      await post("/api/lodging-templates", { name: "Палатка Пети", seats: 3, price: 40, notes: "Двухслойная" }),
      await post("/api/activity-templates", { name: "Рафтинг", description: "Инструктор", seats: 8 }),
    ];
    assert.ok(created.every(([, r]) => r.status === 201));

    await withScreen({ client: gosha }, async (s) => {
      await s.open(`${event.page}/transport`);
      await s.press("Изменить");
      await s.press("Из шаблона");
      await s.waitForText("машина · 4 места · багажник", "другое · без мест · с Финляндского");
      await s.click(choice("Электричка"));
      await s.waitForText("Новый транспорт");
      assert.ok((await s.values(`${modal} input`)).includes("Электричка"));
      await s.fill('input[aria-label="День выезда"]', "2027-07-01");
      await s.click(submit);
      await closed(s);
      await s.press("Из шаблона");
      await s.click(choice("Шкода Пети"));
      await s.waitForText("Новый транспорт");
      await s.fill('input[aria-label="День выезда"]', "2027-07-02");
      await s.click(submit);
      await closed(s);
      await s.waitForText("Шкода Пети", "Электричка");
      const transport = Object.fromEntries(await itemsOf(event, "transport"));
      assert.equal(transport["Электричка"].transportType, "other");
      assert.equal(transport["Электричка"].notes, "С Финляндского");
      assert.ok(!("totalSeats" in transport["Электричка"]));
      const car = transport["Шкода Пети"];
      assert.deepEqual([car.transportType, car.totalSeats, car.notes], ["car", 4, "Багажник"]);

      // Ночлег: цена шаблона не переносится.
      await s.open(`${event.page}/lodging`);
      await s.press("Изменить");
      await s.press("Из шаблона");
      await s.waitForText("3 места · 40 за поездку · двухслойная");
      await s.click(choice("Палатка Пети"));
      await s.waitForText("Новый ночлег");
      assert.equal(await s.value('input[aria-label="Цена"]'), "");
      await s.click(submit);
      await closed(s);
      await s.waitForText("Палатка Пети");
      assert.deepEqual(await itemsOf(event, "tent"), [["Палатка Пети", { kind: "tent", totalSeats: 3, notes: "Двухслойная" }]]);

      // Активность: описание — в примечания, места; цену вводят заново.
      await s.open(`${event.page}/activities`);
      await s.press("Изменить");
      await s.press("Из шаблона");
      await s.waitForText("инструктор · до 8 человек");
      await s.click(choice("Рафтинг"));
      await s.waitForText("Новая активность");
      assert.equal(await s.value('input[aria-label="Цена"]'), "");
      await s.fill('input[aria-label="Цена"]', "60");
      await s.click(submit);
      await closed(s);
      await s.waitForText("Рафтинг");
      assert.deepEqual(await itemsOf(event, "activities"), [
        ["Рафтинг", { notes: "Инструктор", totalSeats: 8, cost: 60 }],
      ]);
    });

    for (const [url, res] of created) assert.equal((await owner.del(`${url}/${res.json.id}`)).status, 200);
  });

  test("в меню блюдо выбирается из справочника, на телефоне тоже", async () => {
    const DATE_PLACE = {
      datePlace: { startDate: "2027-07-06", startTime: "", endDate: "2027-07-06", endTime: "", place: "" },
    };
    const event = await annaTrip("Меню из справочника", DATE_PLACE);
    const dishes = [
      await owner.post("/api/dishes", { name: "Плов", ingredients: [] }),
      await owner.post("/api/dishes", { name: "Гречка с тушёнкой", ingredients: [] }),
    ];
    assert.ok(dishes.every((r) => r.status === 201));
    const group = `${modal} [role=group][aria-label="Из справочника блюд"]`;
    const dish = (name) =>
      `::-p-xpath(//*[@aria-label="Из справочника блюд"]//button[normalize-space()=${JSON.stringify(name)}])`;
    await withScreen({ client: anna, phone: true }, async (s) => {
      await s.open(`${event.page}/food`);
      await s.press("+ Задать блюдо");
      await s.page.waitForSelector(group);
      assert.deepEqual(
        await s.page.$$eval(`${group} button`, (list) => list.map((e) => e.innerText)),
        ["Гречка с тушёнкой", "Плов"]
      );
      await s.click(dish("Плов"));
      assert.ok((await s.values(`${modal} input`)).includes("Плов"));
      assert.equal(await s.page.$eval(dish("Плов"), (e) => e.ariaPressed), "true");
      await s.click(submit);
      await closed(s);
      await s.waitForText("Плов");
      assert.deepEqual((await itemsOf(event, "menu")).map(([name]) => name), ["Плов"]);
    });
    for (const res of dishes) assert.equal((await owner.del(`/api/dishes/${res.json.id}`)).status, 200);
  });
});
