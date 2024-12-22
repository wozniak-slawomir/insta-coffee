import { ElementHandle, Page } from "puppeteer";
import { escapeXpathStr, logger, sleep } from "../utils.ts";
import { join } from "@std/path/join";
import { INSTAGRAM_URL, SCREENSHOTS_PATH } from "../const.ts";

export class PageService {
  #page: Page;
  username: string;

  constructor({ page, username }: { page: Page; username: string }) {
    this.#page = page;
    this.username = username;
  }

  get page() {
    return this.#page;
  }

  async takeScreenshot() {
    if (!Deno.env.get("TAKE_SCREENSHOTS")) return;
    try {
      const fileName = `${new Date().toUTCString()}.jpg`;
      logger.log("Taking screenshot", fileName);
      await this.#page.screenshot({
        path: join(SCREENSHOTS_PATH, this.username, fileName),
        type: "jpeg",
        quality: 30,
      });
    } catch (err) {
      logger.error("Failed to take a screenshot", err);
    }
  }

  async isLoggedIn() {
    return !!(await this.#page.$('[aria-label="Home"]'));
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

  // Tries to accept cookies by clicking through a few possible dialogs
  async tryAcceptCookies(): Promise<void> {
    await this.tryPressButton(
      await this.#page.$(`button::-p-text(${escapeXpathStr("Accept")})`),
      "Accept cookies dialog"
    );
    await this.tryPressButton(
      await this.#page.$(`::-p-text(${escapeXpathStr("Allow all cookies")})`),
      "Accept cookies dialog 2 button 1",
      10000
    );
    await this.tryPressButton(
      await this.#page.$(
        `::-p-text(${escapeXpathStr("Allow essential and optional cookies")})`
      ),
      "Accept cookies dialog 2 button 2",
      10000
    );
  }

  async tryPressButton(
    elementHandle: ElementHandle | null,
    name: string,
    sleepMs = 3000
  ) {
    try {
      if (!elementHandle) {
        logger.warn(`Button not found: ${name}`);
        return;
      }
      logger.log(`Pressing button: ${name}`);
      await elementHandle.click();
      await sleep(sleepMs);
    } catch (err) {
      logger.warn(err);
      await this.takeScreenshot();
      logger.warn(`Failed to press button: ${name}`);
    }
  }
}
