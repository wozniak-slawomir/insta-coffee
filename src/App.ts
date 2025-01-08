import UserAgent from "user-agents";
import { escapeXpathStr, logger, sleep, sleepFixed } from "./utils.ts";
import { PageService } from "./services/pageService.ts";
import { DAY_MS, HOUR_MS } from "./const.ts";
import { CookieService } from "./services/cookieService.ts";
import { Database } from "./services/db.ts";
import { inject, injectable } from "inversify";
import { TYPES } from "./symbols.ts";
import { OptionsRepository } from "./services/optionsRepository.ts";
import { ChecksService } from "./services/checksService.ts";
import { LanguageService } from "./services/LanguageService.ts";
import { GeneratorsService } from "./services/GeneratorsService.ts";
import { UserService } from "./services/userService.ts";

@injectable()
export class App {
  @inject(TYPES.Database) private db: Database;
  @inject(TYPES.PageService) private pageService: PageService;
  @inject(TYPES.CookieService) private cookieService: CookieService;
  @inject(TYPES.OptionsRepository) private optionsRepository: OptionsRepository;
  @inject(TYPES.ChecksService) private checksService: ChecksService;
  @inject(TYPES.LanguageService) private languageService: LanguageService;
  @inject(TYPES.GeneratorsService) private generatorsService: GeneratorsService;
  @inject(TYPES.UserService) private userService: UserService;

  async run() {
    const {
      username: myUsername,
      password,
      enableCookies = true,

      randomizeUserAgent = true,
      userAgent,
    } = this.optionsRepository.getOptions();

    /* eslint-enable no-undef */

    // https://github.com/mifi/SimpleInstaBot/issues/118#issuecomment-1067883091
    await this.pageService.page.setExtraHTTPHeaders({
      "Accept-Language": "en",
    });

    if (randomizeUserAgent) {
      const userAgentGenerated = new UserAgent({ deviceCategory: "desktop" });
      await this.pageService.page.setUserAgent(userAgentGenerated.toString());
    }
    if (userAgent) await this.pageService.page.setUserAgent(userAgent);

    if (enableCookies) await this.cookieService.tryLoadCookies();

    await this.languageService.setEnglishLang(false);

    if (!(await this.pageService.isLoggedIn())) {
      if (!myUsername || !password) {
        await this.cookieService.tryDeleteCookies();
        throw new Error(
          "No longer logged in. Deleting cookies and aborting. Need to provide username/password"
        );
      }

      try {
        await this.pageService.page.click(
          'a[href="/accounts/login/?source=auth_switcher"]'
        );
        await sleep(1000);
      } catch (err) {
        logger.info("No login page button, assuming we are on login form");
      }

      // Mobile version https://github.com/mifi/SimpleInstaBot/issues/7
      await this.pageService.tryPressButton(
        await this.pageService.page.$(
          `button::-p-text(${escapeXpathStr("Log In")})`
        ),
        "Login form button"
      );

      await this.pageService.page.type('input[name="username"]', myUsername, {
        delay: 50,
      });
      await sleep(1000);
      await this.pageService.page.type('input[name="password"]', password, {
        delay: 50,
      });
      await sleep(1000);

      for (;;) {
        const didClickLogin = await this.pageService.tryClickLogin();
        await this.pageService.takeScreenshot();
        if (didClickLogin) break;
        logger.warn(
          "Login button not found. Maybe you can help me click it? And also report an issue on github with a screenshot of what you're seeing :)"
        );
        await sleep(6000);
      }

      await sleepFixed(10000);

      // Sometimes login button gets stuck with a spinner
      // https://github.com/mifi/SimpleInstaBot/issues/25
      if (!(await this.pageService.isLoggedIn())) {
        logger.log("Still not logged in, trying to reload loading page");
        await this.pageService.page.reload();
        await sleep(5000);
      }

      let warnedAboutLoginFail = false;
      while (!(await this.pageService.isLoggedIn())) {
        if (!warnedAboutLoginFail)
          logger.warn(
            'WARNING: Login has not succeeded. This could be because of an incorrect username/password, or a "suspicious login attempt"-message. You need to manually complete the process, or if really logged in, click the Instagram logo in the top left to go to the Home page.'
          );
        warnedAboutLoginFail = true;
        await this.pageService.takeScreenshot();
        await sleep(5000);
      }

      // In case language gets reset after logging in
      // https://github.com/mifi/SimpleInstaBot/issues/118
      await this.languageService.setEnglishLang(true);

      // Mobile version https://github.com/mifi/SimpleInstaBot/issues/7
      await this.pageService.tryPressButton(
        await this.pageService.page.$(
          `button::-p-text(${escapeXpathStr("Save Info")})`
        ),
        "Login info dialog: Save Info"
      );
      // May sometimes be "Save info" too? https://github.com/mifi/instauto/pull/70
      await this.pageService.tryPressButton(
        await this.pageService.page.$(
          `button::-p-text(${escapeXpathStr("Save info")})`
        ),
        "Login info dialog: Save info"
      );
    }

    await this.pageService.tryPressButton(
      await this.pageService.page.$(
        `button::-p-text(${escapeXpathStr("Not Now")})`
      ),
      "Turn on Notifications dialog"
    );

    await this.cookieService.trySaveCookies();

    logger.log(
      `Have followed/unfollowed ${await this.db.getNumFollowedUsersThisTimeUnit(
        HOUR_MS
      )} in the last hour`
    );
    logger.log(
      `Have followed/unfollowed ${await this.db.getNumFollowedUsersThisTimeUnit(
        DAY_MS
      )} in the last 24 hours`
    );
    logger.log(
      `Have liked ${await this.db.getNumLikesThisTimeUnit(
        DAY_MS
      )} images in the last 24 hours`
    );

    try {
      // eslint-disable-next-line no-underscore-dangle
      const detectedUsername = await this.pageService.page.evaluate(
        () => window._sharedData.config.viewer.username
      );
      if (detectedUsername) myUsername = detectedUsername;
    } catch (err) {
      logger.error("Failed to detect username", err);
    }

    if (!myUsername) {
      throw new Error("Don't know what's my username");
    }

    // --- END OF INITIALIZATION
  }
}
