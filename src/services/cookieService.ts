import { Browser } from "puppeteer";
import { logger } from "../utils.ts";
import fs from "fs-extra";
import { APP_BASE_PATH } from "../const.ts";
import { join } from "@std/path/join";

export class CookieService {
  #browser: Browser;
  username: string;

  constructor({ browser, username }: { browser: Browser; username: string }) {
    this.#browser = browser;
    this.username = username;
  }

  async tryLoadCookies() {
    try {
      const cookiesPath = join(
        APP_BASE_PATH,
        "/data",
        this.username,
        "cookies.json"
      );
      const cookies = JSON.parse(await fs.readFile(cookiesPath));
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
      const cookiesPath = join(
        APP_BASE_PATH,
        "/data",
        this.username,
        "cookies.json"
      );

      await fs.outputFile(cookiesPath, JSON.stringify(cookies, null, 2));
    } catch (err) {
      logger.error("Failed to save cookies");
    }
  }

  async tryDeleteCookies() {
    try {
      logger.log("Deleting cookies");
      const cookiesPath = join(
        APP_BASE_PATH,
        "/data",
        this.username,
        "cookies.json"
      );
      await fs.unlink(cookiesPath);
    } catch (err) {
      logger.error("No cookies to delete");
    }
  }
}
