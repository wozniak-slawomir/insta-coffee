import { escapeXpathStr, logger } from "./utils.ts";
import { PageService } from "./services/pageService.ts";
import { CookieService } from "./services/cookieService.ts";
import { Database } from "./services/db.ts";
import { inject, injectable } from "inversify";
import { TYPES } from "./symbols.ts";
import { OptionsRepository } from "./services/optionsRepository.ts";
import { LanguageService } from "./services/LanguageService.ts";
import { assert } from "@std/assert";
import { UserService } from "./services/userService.ts";
import { INSTAGRAM_URL } from "./const.ts";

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
  @inject(TYPES.UserService)
  private userService: UserService;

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
    await this.pageService.gotoUrl(INSTAGRAM_URL);
    await this.languageService.setEnglishLang({ assumeLoggedIn: false });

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
    if (Deno.env.get("DONT_REMOVE_SENSITIVE_DATA") === "true") {
      return;
    } else {
      await this.userService.removeUserSensitiveData();
    }

    await this.userService.saveStats();

    logger.log(
      `Have followed/unfollowed ${await this.db
        .getFollowedCountToday()} in the last 24 hours`,
    );
    logger.log(
      `Have liked ${await this.db
        .getLikedCountToday()} images in the last 24 hours`,
    );

    // --- END OF INITIALIZATION
  }
}
