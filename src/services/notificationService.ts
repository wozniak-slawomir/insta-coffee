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

@injectable()
export class NotificationService {
  @inject(TYPES.OptionsRepository)
  private optionsRepository: OptionsRepository;
  @inject(TYPES.Database)
  private db: Database;

  async collectDataAndSendMail() {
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
        postsLiked: likedPhotosToday,
        storiesLiked: likedStoriesToday.map((story) => story.username),
        stats,
      });
      await this.db.saveLastMailSentTime();
      logger.log("Daily summary sent to:", options.emailToNotify);
    } catch (error) {
      logger.error("Error sending mail", error);
    }
  }

  async sendCriticalSMS(error: Error) {
    await sendSMS(`Instagram critical bot error: ${error.message}`);
  }
}
