// Настоящий Chrome без окна для проверок интерфейса. Берётся установленный в системе;
// другой можно указать в CHROME_PATH. Наружу браузер не выходит.
import assert from "node:assert/strict";
import { after } from "node:test";
import puppeteer from "puppeteer-core";
import { waitFor } from "./helpers.mjs";

const PHONE = { width: 375, height: 667, isMobile: true, hasTouch: true };
const DESKTOP = { width: 1280, height: 900 };

const quote = (text) =>
  text.includes('"') ? `concat("${text.split('"').join(`", '"', "`)}")` : `"${text}"`;
const xpath = (path) => `::-p-xpath(${path})`;

// Окно браузера одного человека.
class Screen {
  errors = [];

  constructor(page, base) {
    this.page = page;
    this.base = base;
    page.on("pageerror", (err) => this.errors.push(`ошибка на странице: ${err}`));
    page.on("console", (m) => {
      // Отказы сервера Chrome тоже пишет в консоль; сбои проверяются ниже по коду ответа.
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) {
        this.errors.push(`консоль: ${m.text()}`);
      }
    });
    page.on("response", (r) => {
      if (r.status() >= 500 && !this.allowServerErrors) {
        this.errors.push(`${r.status()} ${r.url()}`);
      }
    });
  }

  async open(path = "/") {
    await this.page.goto(this.base + path, { waitUntil: "load" });
  }

  path = () => new URL(this.page.url()).pathname;
  text = () => this.page.evaluate(() => document.body?.innerText ?? "");

  async sees(text) {
    return (await this.text()).includes(text);
  }
  async waitForText(...texts) {
    for (const text of texts) await waitFor(`текст «${text}»`, () => this.sees(text));
  }
  async waitForNoText(text) {
    await waitFor(`исчезновение текста «${text}»`, async () => !(await this.sees(text)));
  }
  async waitForPath(path) {
    await waitFor(`переход на ${path}`, () => this.path() === path);
  }

  // Настоящее нажатие в середину: если кнопку что-то закрывает, тест это заметит.
  async click(selector) {
    await this.page.locator(selector).click();
  }
  // Кнопка или ссылка с точным текстом; inside — текст, рядом с которым её искать.
  control(label, inside) {
    const self = `[self::button or self::a][normalize-space()=${quote(label)}]`;
    return inside
      ? xpath(`(//*[normalize-space(text())=${quote(inside)}]/ancestor::*[.//*${self}][1]//*${self})[1]`)
      : xpath(`(//*${self})[1]`);
  }
  async press(label, inside) {
    await this.click(this.control(label, inside));
  }
  async has(label, inside) {
    return (await this.page.$(this.control(label, inside))) !== null;
  }
  // Кнопка нажата (подсвечена), как варианты ответов в опроснике.
  async isChosen(label) {
    const el = await this.page.$(this.control(label));
    return el !== null && (await el.evaluate((e) => e.classList.contains("bg-accent")));
  }

  // Любой элемент с точным текстом.
  label = (text) => xpath(`(//*[normalize-space(text())=${quote(text)}])[1]`);
  input = (label) => xpath(`(//label[normalize-space()=${quote(label)}]/following::input)[1]`);
  hinted = (placeholder) => `input[placeholder=${JSON.stringify(placeholder)}]`;

  async fill(selector, value) {
    const el = await this.page.waitForSelector(selector, { visible: true });
    if (["date", "time"].includes(await el.evaluate((e) => e.type))) {
      await el.evaluate((e, v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v);
        e.dispatchEvent(new Event("input", { bubbles: true }));
      }, value);
      return;
    }
    await el.focus();
    await el.evaluate((e) => e.select());
    await this.page.keyboard.type(value);
    assert.equal(await el.evaluate((e) => e.value), value);
  }
  async value(selector) {
    const el = await this.page.waitForSelector(selector, { visible: true });
    return el.evaluate((e) => e.value);
  }
  values = (selector) => this.page.$$eval(selector, (list) => list.map((e) => e.value));
  rect = (selector) =>
    this.page.$eval(selector, (e) => {
      const { top, bottom, left, right } = e.getBoundingClientRect();
      return { top, bottom, left, right, screen: innerHeight };
    });
}

export async function createBrowser(app) {
  const browser = await puppeteer
    .launch({
      ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
      args: [
        "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
        ...(process.env.CI ? ["--no-sandbox"] : []),
      ],
    })
    .catch((err) => {
      throw new Error(`Не удалось запустить Chrome (путь можно задать в CHROME_PATH): ${err.message}`);
    });
  after(() => browser.close());

  // Открывает чистое окно (client — уже вошедший человек), выполняет проверку и требует,
  // чтобы по дороге не было ошибок на странице и сбоев сервера.
  return async function withScreen({ client, phone = false }, check) {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      await page.setViewport(phone ? PHONE : DESKTOP);
      if (client) {
        const [name, value] = client.cookie.split("=");
        await page.setCookie({ name, value, url: app.base, httpOnly: true });
      }
      const screen = new Screen(page, app.base);
      try {
        await check(screen);
        assert.deepEqual(screen.errors, []);
      } catch (err) {
        const text = await screen.text().catch(() => "—");
        err.message += `\n--- на экране (${page.url()}):\n${text.slice(0, 1500)}\n---`;
        if (screen.errors.length) err.message += `\n${screen.errors.join("\n")}`;
        throw err;
      }
    } finally {
      await context.close();
    }
  };
}
