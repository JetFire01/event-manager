// npm test: собирает приложение в отдельной папке, готовит пустую базу и запускает проверки.
// Настоящие .env, база, Telegram и Pi не используются. --no-build — взять готовую сборку.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const tests = dirname(fileURLToPath(import.meta.url));
const root = dirname(tests);
const cache = process.env.TUSOVKA_BUILD_DIR || join(homedir(), "Library/Caches/tusovka-deploy");
const src = join(cache, "src");
const standalone = join(src, ".next/standalone");

function run(command, args, options) {
  const { status, error } = spawnSync(command, args, { stdio: "inherit", ...options });
  if (error) throw error;
  return status ?? 1;
}

if (!process.argv.includes("--no-build")) {
  const status = run("bash", [join(root, "scripts/build.sh")]);
  if (status) process.exit(status);
}
if (!existsSync(join(standalone, "server.js"))) {
  console.error("Нет готовой сборки — запусти npm test без --no-build");
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), "tusovka-test-"));
let status = 1;
try {
  // Копия: сервер не должен менять сборку, которая потом уедет на Pi.
  const app = join(work, "app");
  cpSync(standalone, app, { recursive: true, verbatimSymlinks: true });
  // Стили и скрипты для браузера standalone-сборка с собой не берёт.
  cpSync(join(src, ".next/static"), join(app, ".next/static"), { recursive: true });
  cpSync(join(src, "public"), join(app, "public"), { recursive: true });

  console.log("== База для тестов");
  const env = { PATH: process.env.PATH, HOME: homedir(), CHECKPOINT_DISABLE: "1" };
  const emptyDb = join(work, "empty.db");
  status = run(join(src, "node_modules/.bin/prisma"), ["migrate", "deploy"], {
    cwd: src,
    env: { ...env, DATABASE_URL: `file:${emptyDb}` },
    stdio: ["ignore", "ignore", "inherit"],
  });

  if (!status) {
    console.log("== Тесты");
    const files = readdirSync(tests).filter((f) => f.endsWith(".test.mjs"));
    status = run(
      process.execPath,
      ["--test", "--test-timeout=120000", "--test-reporter=spec", ...files.map((f) => join(tests, f))],
      { env: { ...process.env, TUSOVKA_TEST_DIR: work } }
    );
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(status);
