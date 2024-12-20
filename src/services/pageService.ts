import { Page } from "puppeteer";
import { logger, sleep } from "../utils.ts";
import { join } from "@std/path/join";
import { INSTAGRAM_URL, SCREENSHOTS_PATH } from "../const.ts";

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
    return await this.#page.goto(url, {
      waitUntil: ["load", "domcontentloaded", "networkidle0"],
    });
  }

  async goHome() {
    return await this.gotoUrl(`${INSTAGRAM_URL}/?hl=en`);
  }

  async gotoWithRetry(url: string, maxAttempts = 3) {
    for (let attempt = 1; ; attempt += 1) {
      logger.log(`Goto ${url}`);
      const response = await this.gotoUrl(url);

      if (!response) continue;

      const status = response.status();
      logger.log("Page loaded");
      await sleep(2000);

      // https://www.reddit.com/r/Instagram/comments/kwrt0s/error_560/
      // https://github.com/mifi/instauto/issues/60
      if (![560, 429].includes(status)) return status;

      if (attempt >= maxAttempts) {
        throw new Error(
          `Navigate to user failed after ${maxAttempts} attempts, last status: ${status}`
        );
      }

      logger.info(`Got ${status} - Retrying request later...`);
      if (status === 429)
        logger.warn(
          "429 Too Many Requests could mean that Instagram suspects you're using a bot. You could try to use the Instagram Mobile app from the same IP for a few days first"
        );
      await sleep((attempt + 1) * 30 * 60 * 1000);
    }
  }
}
