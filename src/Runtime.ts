import { inject, injectable } from "inversify";
import { OPTIONS_DEFAULTS } from "./const/const.ts";
import { App } from "./App.ts";
import { CookieService } from "./services/cookieService.ts";
import { Database } from "./services/db.ts";
import { TYPES } from "./symbols.ts";
import { PageService } from "./services/pageService.ts";
import { InstaCoffeeOptions } from "./types.ts";
import { botTests, logger, shuffleArray, sleep } from "./utils.ts";
import { OptionsRepository } from "./services/optionsRepository.ts";
import { UserService } from "./services/userService.ts";
import { NotificationService } from "./services/notificationService.ts";
import { AIService } from "./services/aiService.ts";

@injectable()
export class Runtime {
  @inject(TYPES.Database)
  private db: Database;
  @inject(TYPES.PageService)
  private pageService: PageService;
  @inject(TYPES.CookieService)
  private cookieService: CookieService;
  @inject(TYPES["Factory<App>"])
  private appFactory: () => App;
  @inject(TYPES.OptionsRepository)
  private optionsRepository: OptionsRepository;
  @inject(TYPES.UserService)
  private userService: UserService;
  @inject(TYPES.NotificationService)
  private notificationService: NotificationService;
  @inject(TYPES.AIService)
  private aiService: AIService;

  private async runForUser(user: InstaCoffeeOptions) {
    await this.initServices(user);
    const options = this.optionsRepository.getOptions();

    logger.log("Starting InstaCoffee for:", options.username);
    await botTests(this.pageService.page);

    await this.appFactory().run();

    // !DEBUG CODE
    await this.pageService.goToUser("fernando_pimenta13");
    await this.pageService.enterPostsFromProfile(3, async () => {
      await this.pageService.analyzePost();
      await this.pageService.tryPressLikeButton();
    });

    await this.userService.unfollowNonMutualFollowers(
      options.unfollowNonMutualAmount,
    );

    await this.userService.processUsersFollowers({
      usersToFollowFollowersOf: options.usersToFollow,
      maxFollowsTotal: options.maxFollowsPerDay,
      enableLikeImages: true,
      likeImagesMax: 3,
    });

    await sleep(60 * 1000);

    await this.notificationService.collectDataAndSendMail();

    logger.log("Done running for:", options.username);

    await sleep(60 * 1000 * 5);
  }

  async run() {
    try {
      const users = this.optionsRepository.getUsers();
      const shuffledUsers = shuffleArray(users);

      for (let i = 0; i < shuffledUsers.length; i++) {
        let runtimeDuration = performance.now();

        await this.runForUser(shuffledUsers[i]);

        runtimeDuration = performance.now() - runtimeDuration;
        logger.log("Runtime duration:", runtimeDuration / 1000, "seconds");
        await this.db.saveRuntimeStats(runtimeDuration / 1000);
        await this.cleanupServices();
      }
    } catch (e) {
      logger.error("App critical error:", e);
      await this.notificationService.sendCriticalSMS(
        e as Error,
      );
    } finally {
      await this.cleanupServices();
    }
  }

  private async initServices(user: InstaCoffeeOptions) {
    await this.db.initNewDb(user.username);
    await this.pageService.initPageService(user.username);
    this.cookieService.initCookieService(user.username);
    const options: InstaCoffeeOptions = {
      ...OPTIONS_DEFAULTS,
      ...user,
    };
    this.optionsRepository.setOptions(options);
    if (!Deno.env.get("SKIP_AI")) {
      await this.aiService.init();
    }
  }

  private async cleanupServices() {
    try {
      await this.db.closeDb();
    } catch (e) {
      logger.error("Error closing db:", e);
    }
    await this.pageService.browser.close();
  }
}
