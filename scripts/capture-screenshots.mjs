import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const OUT = "/opt/cursor/artifacts/screenshots";
const BASE = "http://127.0.0.1:8765/";

async function shot(page, name) {
  await page.screenshot({
    path: `${OUT}/${name}`,
    fullPage: false
  });
  console.log("wrote", name);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome-stable",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  const configs = [
    { name: "lifti-workout-390.png", width: 390, height: 844, hash: "#workout" },
    { name: "lifti-fasting-390.png", width: 390, height: 844, hash: "#fasting" },
    { name: "lifti-history-390.png", width: 390, height: 844, hash: "#history" },
    { name: "lifti-settings-390.png", width: 390, height: 844, hash: "#settings" },
    { name: "lifti-workout-768.png", width: 768, height: 1024, hash: "#workout" },
    { name: "lifti-workout-1440.png", width: 1440, height: 900, hash: "#workout" }
  ];

  for (const config of configs) {
    const context = await browser.newContext({
      viewport: { width: config.width, height: config.height },
      deviceScaleFactor: 2
    });
    const page = await context.newPage();
    await page.goto(`${BASE}${config.hash}`, { waitUntil: "networkidle" });
    await page.waitForSelector(".bottom-nav, .nav-item, .empty-state, .exercise-list", { timeout: 10000 });
    await page.waitForTimeout(400);
    await shot(page, config.name);
    await context.close();
  }

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
