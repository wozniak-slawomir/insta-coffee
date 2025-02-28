import { inject, injectable } from "inversify";
import { escapeXpathStr, logger, sleep } from "../utils.ts";
import { PageService } from "./pageService.ts";
import { TYPES } from "../symbols.ts";
import { INSTAGRAM_URL } from "../const/const.ts";

@injectable()
export class LanguageService {
  @inject(TYPES.PageService)
  private pageService: PageService;

  language: string;

  constructor() {
    this.language = "en";
  }

  setLanguage(language: string) {
    this.language = language;
  }

  // https://github.com/mifi/SimpleInstaBot/issues/28
  async setLang(short: string, long: string, assumeLoggedIn = false) {
    logger.log(`Setting language to ${long} (${short})`);

    try {
      await sleep(1000);

      // when logged in, we need to go to account in order to be able to check/set language
      // (need to see the footer)
      if (assumeLoggedIn) {
        await this.pageService.gotoUrl(`${INSTAGRAM_URL}/language/preferences`);
      } else {
        await this.pageService.goHome();
      }

      await sleep(3000);
      await this.pageService.tryAcceptCookies();

      const elementHandle = await this.pageService.page.$(
        `select option::-p-text(${escapeXpathStr(long)})[value='${short}']`,
      );
      if (!elementHandle) {
        throw new Error("Language selector not found");
      }
      logger.log("Found language selector");

      // https://stackoverflow.com/questions/45864516/how-to-select-an-option-from-dropdown-select
      const alreadyEnglish = await this.pageService.page.evaluate(
        (selectElem, short2) => {
          if (selectElem.selected) return true; // already selected?
          selectElem.selected = true;
          // eslint-disable-next-line no-undef
          const event = new Event("change", { bubbles: true });
          selectElem.dispatchEvent(event);
          return false;
        },
        elementHandle,
        short,
      );

      if (alreadyEnglish) {
        logger.log("Already English language");
        if (!assumeLoggedIn) {
          await this.pageService.goHome(); // because we were on the settings page
          await sleep(1000);
        }
        return;
      }

      logger.log("Selected language");
      await sleep(3000);
      await this.pageService.goHome();
      await sleep(1000);
    } catch (err) {
      logger.error("Failed to set language, trying fallback (cookie)", err);
      // This doesn't seem to always work, hence why it's just a fallback now
      await this.pageService.takeScreenshot();
      await this.pageService.goHome();
      await sleep(1000);

      await this.pageService.browser.setCookie({
        name: "ig_lang",
        value: "en",
        domain: "www.instagram.com",
        path: "/",
        expires: -1,
        size: 9,
        httpOnly: false,
        secure: true,
        session: true,
        priority: "Medium",
        sameParty: false,
        sourceScheme: "Secure",
      });
      await sleep(1000);
      await this.pageService.goHome();
      await sleep(3000);
    }
  }

  async setEnglishLang({ assumeLoggedIn }: { assumeLoggedIn: boolean }) {
    await this.pageService.takeScreenshot();
    if (
      await this.pageService.page.$("[aria-label='Switch Display Language'")
    ) {
      logger.log("Already English");
      return;
    }
    await this.setLang("en", "English", assumeLoggedIn);
  }
}
