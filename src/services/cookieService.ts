import { logger } from "../utils.ts";
import fs from "fs-extra";
import { join } from "@std/path/join";
import { inject, injectable } from "inversify";
import { TYPES } from "../symbols.ts";
import { PageService } from "./pageService.ts";

@injectable()
export class CookieService {
  @inject(TYPES.PageService) private pageService: PageService;

  username: string;

  initCookieService(username: string) {
    this.username = username;
  }

  async tryLoadCookies() {
    Deno.env.set("APP_BASE_PATH", "/app");
    try {
      const cookiesPath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "cookies.json"
      );
      const cookies = JSON.parse(await fs.readFile(cookiesPath));
      for (const cookie of cookies) {
        if (cookie.name !== "ig_lang")
          await this.pageService.browser.setCookie(cookie);
      }
    } catch (err) {
      logger.error("No cookies found", err);
    }
  }

  async trySaveCookies() {
    Deno.env.set("APP_BASE_PATH", "/app");
    try {
      logger.log("Saving cookies");
      const cookies = await this.pageService.browser.cookies();
      const cookiesPath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "cookies.json"
      );

      await fs.outputFile(cookiesPath, JSON.stringify(cookies, null, 2));
    } catch (err) {
      logger.error("Failed to save cookies", err);
    }
  }

  async tryDeleteCookies() {
    Deno.env.set("APP_BASE_PATH", "/app");
    try {
      logger.log("Deleting cookies");
      const cookiesPath = join(
        Deno.env.get("APP_BASE_PATH") as string,
        "/data",
        this.username,
        "cookies.json"
      );
      await fs.unlink(cookiesPath);
    } catch (err) {
      logger.error("No cookies to delete", err);
    }
  }
}
