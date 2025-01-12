import { inject, injectable } from "inversify";
import { TYPES } from "../symbols.ts";
import { DatabaseService } from "./databaseService.ts";
import { logger } from "../utils.ts";
import { OptionsRepository } from "./optionsRepository.ts";
import { DAY_MS, HOUR_MS } from "../const.ts";

@injectable()
export class ChecksService {
  @inject(TYPES.DatabaseService)
  private db: DatabaseService;
  @inject(TYPES.OptionsRepository)
  private optionsRepository: OptionsRepository;

  async checkReachedFollowedUserDayLimit() {
    const { maxFollowsPerDay } = this.optionsRepository.getOptions();
    if (
      (await this.db.getNumFollowedUsersThisTimeUnit(DAY_MS)) >=
        maxFollowsPerDay
    ) {
      logger.log("Have reached daily follow/unfollow limit.");
      // await sleep(10 * 60 * 1000);
    }
  }

  async checkReachedFollowedUserHourLimit() {
    const { maxFollowsPerHour } = this.optionsRepository.getOptions();
    if (
      (await this.db.getNumFollowedUsersThisTimeUnit(HOUR_MS)) >=
        maxFollowsPerHour
    ) {
      logger.log("Have reached hourly follow rate limit.");
      // await sleep(10 * 60 * 1000);
    }
  }

  async checkReachedLikedUserDayLimit() {
    const { maxLikesPerDay } = this.optionsRepository.getOptions();

    if ((await this.db.getNumLikesThisTimeUnit(DAY_MS)) >= maxLikesPerDay) {
      logger.log("Have reached daily like rate limit.");
      // await sleep(10 * 60 * 1000);
    }
  }

  async haveRecentlyFollowedUser(username: string) {
    const { dontUnfollowUntilTimeElapsed = 3 * 24 * 60 * 60 * 1000 } = this
      .optionsRepository.getOptions();
    const followedUserEntry = await this.db.getPrevFollowedUser(username);
    if (!followedUserEntry) return false; // We did not previously follow this user, so don't know
    return new Date().getTime() - followedUserEntry.time <
      dontUnfollowUntilTimeElapsed;
  }

  async throttle() {
    await this.checkReachedFollowedUserDayLimit();
    await this.checkReachedFollowedUserHourLimit();
    await this.checkReachedLikedUserDayLimit();
  }
}
