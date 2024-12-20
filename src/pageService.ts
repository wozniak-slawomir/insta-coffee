import { Page } from "puppeteer";
import { logger } from "./utils.ts";
import { join } from "@std/path/join";
import { INSTAGRAM_URL, SCREENSHOTS_PATH } from "./const.ts";

export class PageService {
  #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  get page() {
    return this.#page;
  }

  async takeScreenshot() {
    try {
      const fileName = `${new Date().toUTCString()}.jpg`;
      logger.log("Taking screenshot", fileName);
      await this.#page.screenshot({
        path: join(SCREENSHOTS_PATH, fileName),
        type: "jpeg",
        quality: 30,
      });
    } catch (err) {
      logger.error("Failed to take a screenshot", err);
    }
  }

  // See https://github.com/mifi/SimpleInstaBot/issues/140#issuecomment-1149105387
  async gotoUrl(url: string) {
    await this.#page.goto(url, {
      waitUntil: ["load", "domcontentloaded", "networkidle0"],
    });
  }

  async goHome() {
    await this.gotoUrl(`${INSTAGRAM_URL}/?hl=en`);
  }
}
