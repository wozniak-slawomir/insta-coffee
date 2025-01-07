import { inject, injectable } from "inversify";
import { TYPES } from "../symbols.ts";
import { Database } from "./db.ts";
import { logger } from "../utils.ts";
import { OptionsRepository } from "./optionsRepository.ts";

const dayMs = 24 * 60 * 60 * 1000;
const hourMs = 60 * 60 * 1000;

@injectable()
export class ChecksService {
  @inject(TYPES.Database) private db: Database;
  @inject(TYPES.OptionsRepository) private optionsRepository: OptionsRepository;

  async checkReachedFollowedUserDayLimit() {
    const { maxFollowsPerDay } = this.optionsRepository.getOptions();
    if (
      (await this.db.getNumFollowedUsersThisTimeUnit(dayMs)) >= maxFollowsPerDay
    ) {
      logger.log("Have reached daily follow/unfollow limit.");
      // await sleep(10 * 60 * 1000);
    }
  }

  async checkReachedFollowedUserHourLimit() {
    const { maxFollowsPerHour } = this.optionsRepository.getOptions();
    if (
      (await this.db.getNumFollowedUsersThisTimeUnit(hourMs)) >=
      maxFollowsPerHour
    ) {
      logger.log("Have reached hourly follow rate limit.");
      // await sleep(10 * 60 * 1000);
    }
  }

  async checkReachedLikedUserDayLimit() {
    const { maxLikesPerDay } = this.optionsRepository.getOptions();

    if ((await this.db.getNumLikesThisTimeUnit(dayMs)) >= maxLikesPerDay) {
      logger.log("Have reached daily like rate limit.");
      // await sleep(10 * 60 * 1000);
    }
  }

  async throttle() {
    await this.checkReachedFollowedUserDayLimit();
    await this.checkReachedFollowedUserHourLimit();
    await this.checkReachedLikedUserDayLimit();
  }
}
