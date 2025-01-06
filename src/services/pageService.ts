import { ElementHandle, Page } from "puppeteer";
import { escapeXpathStr, getUserPageUrl, logger, sleep } from "../utils.ts";
import { join } from "@std/path/join";
import { INSTAGRAM_URL } from "../const.ts";
import fs from "fs-extra";
import { injectable } from "inversify";
import { Browser } from "./browser.ts";
import { Browser as PuppetterBrowser } from "puppeteer";

@injectable()
export class PageService {
  page: Page;
  browser: PuppetterBrowser;
  username: string;

  async initPageService(username: string) {
    this.browser = await new Browser().init();
    this.page = await this.browser.newPage();
    this.username = username;

    return this;
  }

  async checkActionBlocked() {
    if (await this.isActionBlocked()) {
      throw new Error("Aborted session due to action blocked");
    }
  }

  async takeScreenshot() {
    if (!Deno.env.get("TAKE_SCREENSHOTS")) return;
    try {
      fs.ensureDirSync(
        join(Deno.env.get("SCREENSHOTS_PATH") as string, this.username)
      );
      const fileName = `${new Date().toUTCString()}.jpg`;
      logger.log("Taking screenshot", fileName);
      await this.page.screenshot({
        path: join(
          Deno.env.get("SCREENSHOTS_PATH") as string,
          this.username,
          fileName
        ),
        type: "jpeg",
        quality: 30,
      });
    } catch (err) {
      logger.error("Failed to take a screenshot", err);
    }
  }

  async isLoggedIn() {
    return !!(await this.page.$('[aria-label="Home"]'));
  }

  // How to test xpaths in the browser:
  // document.evaluate("your xpath", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null ).singleNodeValue
  async findButtonWithText(text: string) {
    // todo escape text?

    // button seems to look like this now:
    // <button class="..."><div class="...">Follow</div></button>
    // https://sqa.stackexchange.com/questions/36918/xpath-text-buy-now-is-working-but-not-containstext-buy-now
    // https://github.com/mifi/SimpleInstaBot/issues/106
    const elementHandles = await this.page.$(
      `header button::-p-text(${escapeXpathStr(text)})`
    );
    return elementHandles ?? undefined;
  }

  async isActionBlocked() {
    if (await this.page.$(`*::-p-text(${escapeXpathStr("Action Blocked")})`))
      return true;
    if (await this.page.$(`*::-p-text(${escapeXpathStr("Try Again Later")})`))
      return true;
    return false;
  }

  isAlreadyOnUserPage(username: string) {
    const url = getUserPageUrl(username);
    // optimization: already on URL? (ignore trailing slash)
    return this.page.url().replace(/\/$/, "") === url.replace(/\/$/, "");
  }

  // See https://github.com/mifi/SimpleInstaBot/issues/140#issuecomment-1149105387
  async gotoUrl(url: string) {
    return await this.page.goto(url, {
      waitUntil: ["load", "domcontentloaded", "networkidle0"],
    });
  }

  async goHome() {
    return await this.gotoUrl(`${INSTAGRAM_URL}/?hl=en`);
  }

  async getPageJson() {
    const pre = await this.page.$("pre");
    if (!pre) {
      logger.error("No pre element found");
      throw new Error("No pre element found");
    }
    return JSON.parse(await (await pre.getProperty("textContent")).jsonValue());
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
      await this.page.$(`button::-p-text(${escapeXpathStr("Accept")})`),
      "Accept cookies dialog"
    );
    await this.tryPressButton(
      await this.page.$(`::-p-text(${escapeXpathStr("Allow all cookies")})`),
      "Accept cookies dialog 2 button 1",
      10000
    );
    await this.tryPressButton(
      await this.page.$(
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

  async findFollowButton() {
    let button = await this.findButtonWithText("Follow");
    if (button) return button;

    button = await this.findButtonWithText("Follow Back");
    if (button) return button;

    return undefined;
  }

  async findUnfollowButton() {
    let button = await this.findButtonWithText("Following");
    if (button) return button;

    button = await this.findButtonWithText("Requested");
    if (button) return button;

    let elementHandles = await this.page.$(
      "header button span[aria-label='Following']"
    );
    if (elementHandles) return elementHandles;

    elementHandles = await this.page.$(
      "header button span[aria-label='Requested']"
    );
    if (elementHandles) return elementHandles;

    elementHandles = await this.page.$(
      "header button svg[aria-label='Following']"
    );
    if (elementHandles) return elementHandles;

    elementHandles = await this.page.$(
      "header button svg[aria-label='Requested']"
    );
    if (elementHandles) return elementHandles;

    return undefined;
  }

  async findUnfollowConfirmButton() {
    let elementHandles = await this.page.$(
      `button::-p-text(${escapeXpathStr("Unfollow")})`
    );
    if (elementHandles) return elementHandles;

    // https://github.com/mifi/SimpleInstaBot/issues/191
    elementHandles = await this.page.$(
      `button[role="button"]::-p-text(${escapeXpathStr("Unfollow")})`
    );
    return elementHandles;
  }

  async tryClickLogin() {
    const tryClickButton = async (xpath: string) => {
      const btn = await this.page.$(xpath);
      if (!btn) return false;
      await btn.click();
      return true;
    };

    if (await tryClickButton(`button::-p-text(${escapeXpathStr("Log In")})`))
      return true;
    if (await tryClickButton(`button::-p-text(${escapeXpathStr("Log in")})`))
      return true;
    if (await tryClickButton(`div::-p-text(${escapeXpathStr("Log in")})`))
      return true;
    if (await tryClickButton(`div::-p-text(${escapeXpathStr("Log in")})`))
      return true;
    // https://github.com/mifi/instauto/pull/110 https://github.com/mifi/instauto/issues/109
    return false;
  }

  async navigateToUser(username: string) {
    if (this.isAlreadyOnUserPage(username)) return true;

    // logger.log('navigating from', page.url(), 'to', url);
    logger.log(`Navigating to user ${username}`);

    const url = getUserPageUrl(username);
    const status = await this.gotoWithRetry(url);
    if (status === 404) {
      logger.warn("User page returned 404");
      return false;
    }

    if (status === 200) {
      // logger.log('Page returned 200 ☑️');
      // some pages return 200 but nothing there (I think deleted accounts)
      // https://github.com/mifi/SimpleInstaBot/issues/48
      // example: https://www.instagram.com/victorialarson__/
      // so we check if the page has the user's name on it
      const elementHandle = await this.page.$(
        `span::-p-text(${escapeXpathStr(username)})`
      );
      if (!elementHandle) logger.warn(`Cannot find text "${username}" on page`);
      return !!elementHandle;
    }

    throw new Error(`Navigate to user failed with status ${status}`);
  }

  async navigateToUserWithCheck(username: string) {
    if (!(await this.navigateToUser(username))) {
      await this.takeScreenshot();
      throw new Error("User not found");
    }
  }
}
