import { inject, injectable } from "inversify";
import { OPTIONS_DEFAULTS } from "./const.ts";
import { App } from "./App.ts";
import { CookieService } from "./services/cookieService.ts";
import { Database } from "./services/db.ts";
import { TYPES } from "./symbols.ts";
import { PageService } from "./services/pageService.ts";
import { InstagramBotOptions } from "./types.ts";
import { botTests, logger, shuffleArray, sleep } from "./utils.ts";
import { OptionsRepository } from "./services/optionsRepository.ts";
import { UserService } from "./services/userService.ts";
import { NotificationService } from "./services/notificationService.ts";
import { sendSMS } from "./services/sms.ts";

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

  private async runForUser(user: InstagramBotOptions) {
    await this.initServices(user);
    await botTests(this.pageService.page);

    const options = this.optionsRepository.getOptions();

    logger.log("Starting bot for:", options.username);
    await this.appFactory().run();

    // This can be used to unfollow people:
    // Will unfollow auto-followed AND manually followed accounts who are not following us back, after some time has passed
    // The time is specified by config option dontUnfollowUntilTimeElapsed
    // await instauto.unfollowNonMutualFollowers();
    // await instauto.sleep(10 * 60 * 1000);

    // Unfollow previously auto-followed users (regardless of whether or not they are following us back)
    // after a certain amount of days (2 weeks)
    // Leave room to do following after this too (unfollow 2/3 of maxFollowsPerDay)

    // TODO: Not yet implemented
    // const unfollowedCount = await this.userService.unfollowOldFollowed({
    //   ageInDays: 14,
    //   limit: options.maxFollowsPerDay * (2 / 3),
    // });

    // if (unfollowedCount > 0) await sleep(10 * 60 * 1000);

    // List of usernames that we should follow the followers of, can be celebrities etc.

    // Now go through each of these and follow a certain amount of their followers
    await this.userService.processUsersFollowers({
      usersToFollowFollowersOf: options.usersToFollow,
      maxFollowsTotal: options.maxFollowsPerDay,
      enableLikeImages: true,
      likeImagesMax: 3,
    });

    await sleep(60 * 1000);

    await this.notificationService.collectDataAndSendMail();

    logger.log("Done running for:", options.username);

    await this.pageService.browser.close();
    await sleep(60 * 1000 * 5);
  }

  async run() {
    try {
      const users = this.optionsRepository.getUsers();
      const shuffledUsers = shuffleArray(users);

      for (let i = 0; i < shuffledUsers.length; i++) {
        await this.runForUser(shuffledUsers[i]);
      }
    } catch (e) {
      logger.error("App critical error:", e);
      await sendSMS(new Error(`App critical error: ${e}`));
    }
  }

  private async initServices(user: InstagramBotOptions) {
    await this.db.initNewDb(user.username);
    await this.pageService.initPageService(user.username);
    this.cookieService.initCookieService(user.username);
    const options: InstagramBotOptions = {
      ...OPTIONS_DEFAULTS,
      ...user,
    };
    this.optionsRepository.setOptions(options);
  }
}
