import { inject, injectable } from "inversify";
import { TYPES } from "../symbols.ts";
import { OptionsRepository } from "./optionsRepository.ts";
import {
  getBackXDays,
  getPrevMidnight,
  logger,
  shouldSendMailToday,
} from "../utils.ts";
import { Database } from "./db.ts";
import { sendMail } from "./mail.ts";
import { sendSMS } from "./sms.ts";
import { NotificationType } from "../types.ts";

@injectable()
export class NotificationService {
  @inject(TYPES.OptionsRepository)
  private optionsRepository: OptionsRepository;
  @inject(TYPES.Database)
  private db: Database;

  async collectDataAndSendMail() {
    const options = this.optionsRepository.getOptions();

    const lastMailSentTime = await this.db.getLastMailSentTime();
    if (
      lastMailSentTime &&
      shouldSendMailToday(lastMailSentTime) === false
    ) {
      logger.log("Not sending mail today. Already sent one.");
      return;
    }

    const [
      followedToday,
      unfollowedToday,
      likedPhotosToday,
      likedStoriesToday,
    ] = await Promise.all([
      this.db.getFollowedToday(),
      this.db.getUnfollowedToday(),
      this.db.getLikedPhotosToday(),
      this.db.getLikedStoriesToday(),
    ]);

    const pureInstaCoffeeFollowersListThisMonth = await this.db.getOnlyICEvents(
      getBackXDays(30),
      {
        event_type: [NotificationType.followed],
      },
    );

    const pureInstaCoffeeFollowersCount = await Promise.all([
      this.calcNewFollowers(90),
      this.calcNewFollowers(30),
      this.calcNewFollowers(7),
    ]);

    const pureInstaCoffeeLikesThisMonth = await this.calcNewLikes(30);

    const totalStats = await Promise.all([
      this.db.getOldestStats(getBackXDays(90)),
      this.db.getOldestStats(getBackXDays(30)),
      this.db.getOldestStats(getBackXDays(7)),
      this.db.getOldestStats(getPrevMidnight()),
    ]);

    await sendMail({
      username: options.username,
      receiver: options.emailToNotify,
      usersFollowed: followedToday,
      usersUnfollowed: unfollowedToday,
      postsLiked: likedPhotosToday,
      storiesLiked: likedStoriesToday.map((story) => story.username),
      pureInstaCoffeeFollowersListThisMonth,
      pureInstaCoffeeFollowersCount,
      pureInstaCoffeeLikesThisMonth,
      totalStats,
    });
    await this.db.saveLastMailSentTime();
    logger.log("Daily summary sent to:", options.emailToNotify);
  }

  private async calcNewFollowers(days: number) {
    const followed = await this.db.getOnlyICEvents(getBackXDays(days), {
      event_type: [NotificationType.followed],
    });
    return followed.length;
  }

  private async calcNewLikes(days: number) {
    const likedPosts = await this.db.getOnlyICEvents(getBackXDays(days), {
      event_type: [NotificationType.post_like],
    });
    const likedStories = await this.db.getOnlyICEvents(getBackXDays(days), {
      event_type: [NotificationType.story_like],
    });

    return likedPosts.concat(likedStories);
  }

  private async calcNewStoryLikes(days: number) {
    const liked = await this.db.getOnlyICEvents(getBackXDays(days), {
      event_type: [NotificationType.story_like],
    });
    return liked.length;
  }

  async sendCriticalSMS(error: Error) {
    await sendSMS(`InstaCoffee critical error: ${error.message}`);
  }
}
