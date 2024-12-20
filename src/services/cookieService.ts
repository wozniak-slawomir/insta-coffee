import { Browser } from "puppeteer";
import { logger } from "../utils.ts";
import fs from "fs-extra";
import { COOKIES_PATH } from "../const.ts";

export class CookieService {
  #browser: Browser;

  constructor(browser: Browser) {
    this.#browser = browser;
  }

  async tryLoadCookies() {
    try {
      const cookies = JSON.parse(await fs.readFile(COOKIES_PATH));
      for (const cookie of cookies) {
        if (cookie.name !== "ig_lang") await this.#browser.setCookie(cookie);
      }
    } catch (err) {
      logger.error("No cookies found");
    }
  }

  async trySaveCookies() {
    try {
      logger.log("Saving cookies");
      const cookies = await this.#browser.cookies();

      await fs.writeFile(COOKIES_PATH, JSON.stringify(cookies, null, 2));
    } catch (err) {
      logger.error("Failed to save cookies");
    }
  }

  async tryDeleteCookies() {
    try {
      logger.log("Deleting cookies");
      await fs.unlink(COOKIES_PATH);
    } catch (err) {
      logger.error("No cookies to delete");
    }
  }
}
