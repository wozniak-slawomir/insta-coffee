import { Page } from "puppeteer";
import { logger } from "./utils.ts";
import { join } from "@std/path/join";

const screenshotsPath = "./screenshots"; // Make it constant or export somewhere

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
        path: join(screenshotsPath, fileName),
        type: "jpeg",
        quality: 30,
      });
    } catch (err) {
      logger.error("Failed to take screenshot", err);
    }
  }
}
