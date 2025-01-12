import { logger } from "../utils.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { join } from "@std/path/join";
import { inject, injectable } from "inversify";
import { TYPES } from "../symbols.ts";
import { PageService } from "./pageService.ts";

@injectable()
export class CookieService {
  @inject(TYPES.PageService)
  private pageService: PageService;

  username: string;

  initCookieService(username: string) {
    this.username = username;
  }

  async tryLoadCookies() {
    try {
      const cookiesPath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "cookies.json",
      );
      const cookies = JSON.parse(fs.readFileSync(cookiesPath));
      for (const cookie of cookies) {
        if (cookie.name !== "ig_lang") {
          await this.pageService.browser.setCookie(cookie);
        }
      }
    } catch (err) {
      logger.error("No cookies found", err);
    }
  }

  async trySaveCookies() {
    try {
      logger.log("Saving cookies");
      const cookies = await this.pageService.browser.cookies();
      const cookiesPath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "cookies.json",
      );

      await fs.outputFile(cookiesPath, JSON.stringify(cookies, null, 2));
    } catch (err) {
      logger.error("Failed to save cookies", err);
    }
  }

  async tryDeleteCookies() {
    try {
      logger.log("Deleting cookies");
      const cookiesPath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "cookies.json",
      );
      await fs.unlink(cookiesPath);
    } catch (err) {
      logger.error("No cookies to delete", err);
    }
  }

  async saveLocalStorage() {
    try {
      const json = await this.pageService.page.evaluate(() => {
        const json = {};
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          // @ts-ignore
          json[key] = localStorage.getItem(key as string);
        }
        return json;
      });
      const storagePath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "localStorage.json",
      );
      fs.outputFileSync(storagePath, JSON.stringify(json, null, 2));
    } catch (err) {
      logger.error("Failed to save local storage", err);
    }
  }

  async restoreLocalStorage() {
    try {
      const storagePath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "localStorage.json",
      );
      const json = JSON.parse(fs.readFileSync(storagePath, "utf8"));
      await this.pageService.page.evaluate((json) => {
        localStorage.clear();
        for (let key in json) {
          localStorage.setItem(key, json[key]);
        }
      }, json);
    } catch (err) {
      logger.error("Failed to restore local storage", err);
    }
  }
}
