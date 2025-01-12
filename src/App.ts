import { escapeXpathStr, logger, sleep, sleepFixed } from "./utils.ts";
import { PageService } from "./services/pageService.ts";
import { DAY_MS, HOUR_MS } from "./const.ts";
import { CookieService } from "./services/cookieService.ts";
import { Database } from "./services/db.ts";
import { inject, injectable } from "inversify";
import { TYPES } from "./symbols.ts";
import { OptionsRepository } from "./services/optionsRepository.ts";
import { LanguageService } from "./services/LanguageService.ts";
import { assert } from "@std/assert";

@injectable()
export class App {
  @inject(TYPES.Database)
  private db: Database;
  @inject(TYPES.PageService)
  private pageService: PageService;
  @inject(TYPES.CookieService)
  private cookieService: CookieService;
  @inject(TYPES.OptionsRepository)
  private optionsRepository: OptionsRepository;
  @inject(TYPES.LanguageService)
  private languageService: LanguageService;

  async run() {
    const {
      username: myUsername,
      password,
    } = this.optionsRepository.getOptions();

    assert(myUsername, password);

    // https://github.com/mifi/SimpleInstaBot/issues/118#issuecomment-1067883091
    await this.pageService.page.setExtraHTTPHeaders({
      "Accept-Language": "en",
    });

    await this.cookieService.tryLoadCookies();
    await this.cookieService.restoreLocalStorage();
    await this.languageService.setEnglishLang({ assumeLoggedIn: false }); // Goes to main page too

    await this.pageService.tryLogin();
    // In case language gets reset after logging in
    // https://github.com/mifi/SimpleInstaBot/issues/118
    await this.languageService.setEnglishLang({ assumeLoggedIn: true });
    await this.pageService.trySaveLoginInfo();

    await this.pageService.tryPressButton(
      await this.pageService.page.$(
        `button::-p-text(${escapeXpathStr("Not Now")})`,
      ),
      "Turn on Notifications dialog",
    );

    await this.cookieService.trySaveCookies();
    await this.cookieService.saveLocalStorage();

    logger.log(
      `Have followed/unfollowed ${await this.db.getNumFollowedUsersThisTimeUnit(
        HOUR_MS,
      )} in the last hour`,
    );
    logger.log(
      `Have followed/unfollowed ${await this.db.getNumFollowedUsersThisTimeUnit(
        DAY_MS,
      )} in the last 24 hours`,
    );
    logger.log(
      `Have liked ${await this.db.getNumLikesThisTimeUnit(
        DAY_MS,
      )} images in the last 24 hours`,
    );

    try {
      // eslint-disable-next-line no-underscore-dangle
      const detectedUsername = await this.pageService.page.evaluate(
        () => window._sharedData.config.viewer.username,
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
