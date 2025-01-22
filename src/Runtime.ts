import { inject, injectable } from "inversify";
import users from "../users.ts";
import { OPTIONS_DEFAULTS } from "./const.ts";
import { App } from "./App.ts";
import { CookieService } from "./services/cookieService.ts";
import { Database } from "./services/db.ts";
import { sendMail } from "./services/mail.ts";
import { TYPES } from "./symbols.ts";
import { PageService } from "./services/pageService.ts";
import { InstagramBotOptions } from "./types.ts";
import {
  botTests,
  getBackXDays,
  getPrevMidnight,
  logger,
  shouldSendMailToday,
  shuffleArray,
  sleep,
} from "./utils.ts";
import { OptionsRepository } from "./services/optionsRepository.ts";
import { UserService } from "./services/userService.ts";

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

  async run() {
    const shuffledUsers = shuffleArray(users);

    for (let i = 0; i < shuffledUsers.length; i++) {
      // @ts-ignore user will be moved to a database either way
      await this.initServices(shuffledUsers[i]);
      await botTests(this.pageService.page);

      const options = this.optionsRepository.getOptions();

      logger.log("Starting bot for:", options.username);
      await this.appFactory().run();

      await this.pageService.likeHomePagePosts(1);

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

      await this.collectDataAndSendMail();

      logger.log("Done running for:", options.username);

      await this.pageService.browser.close();
      await sleep(60 * 1000 * 5);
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

  private async collectDataAndSendMail() {
    const options = this.optionsRepository.getOptions();

    try {
      const lastMailSentTime = await this.db.getLastMailSentTime();
      if (
        lastMailSentTime &&
        shouldSendMailToday(lastMailSentTime) === false
      ) {
        logger.log("Not sending mail today. Already sent one.");
        return;
      }

      const [followedToday, unfollowedToday, likedToday] = await Promise.all([
        this.db.getFollowedToday(),
        this.db.getUnfollowedToday(),
        this.db.getLikedToday(),
      ]);

      const stats = await Promise.all([
        this.db.getOldestStats(getBackXDays(90)),
        this.db.getOldestStats(getBackXDays(30)),
        this.db.getOldestStats(getBackXDays(7)),
        this.db.getOldestStats(getPrevMidnight()),
      ]);

      await sendMail({
        username: options.username,
        receiver: options.emailToNotify,
        usersFollowed: followedToday.map((user) => user.username),
        usersUnfollowed: unfollowedToday.map((user) => user.username),
        postsLiked: likedToday,
        stats,
      });
      await this.db.saveLastMailSentTime();
      logger.log("Daily summary sent to:", options.emailToNotify);
    } catch (error) {
      logger.error("Error sending mail", error);
    }
  }
}
