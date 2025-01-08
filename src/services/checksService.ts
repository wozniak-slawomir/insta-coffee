import { inject, injectable } from "inversify";
import { TYPES } from "../symbols.ts";
import { Database } from "./db.ts";
import { escapeXpathStr, logger } from "../utils.ts";
import { OptionsRepository } from "./optionsRepository.ts";
import { DAY_MS, HOUR_MS } from "../const.ts";
import { PageService } from "./pageService.ts";

@injectable()
export class ChecksService {
  @inject(TYPES.Database) private db: Database;
  @inject(TYPES.OptionsRepository) private optionsRepository: OptionsRepository;
  @inject(TYPES.PageService) private pageService: PageService;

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
    const { dontUnfollowUntilTimeElapsed = 3 * 24 * 60 * 60 * 1000 } =
      this.optionsRepository.getOptions();
    const followedUserEntry = await this.db.getPrevFollowedUser(username);
    if (!followedUserEntry) return false; // We did not previously follow this user, so don't know
    return (
      new Date().getTime() - followedUserEntry.time <
      dontUnfollowUntilTimeElapsed
    );
  }

  async throttle() {
    await this.checkReachedFollowedUserDayLimit();
    await this.checkReachedFollowedUserHourLimit();
    await this.checkReachedLikedUserDayLimit();
  }

  async doesUserFollowMe(username: string, myUserId: string) {
    const { username: myUsername } = this.optionsRepository.getOptions();
    try {
      logger.info("Checking if user", username, "follows us");
      const { id: userId } = await this.pageService.navigateToUserAndGetData(
        username
      );

      const elementHandles = await this.pageService.page.$(
        `a::-p-text(${escapeXpathStr("following")})[href*='/following']`
      );
      if (!elementHandles) throw new Error("Following button not found");

      const [foundResponse] = await Promise.all([
        this.pageService.page.waitForResponse((response) => {
          const request = response.request();
          return (
            request.method() === "GET" &&
            new RegExp(
              `instagram.com/api/v1/friendships/${userId}/following/`
            ).test(request.url())
          );
        }),
        elementHandles.click(),
        // page.waitForNavigation({ waitUntil: 'networkidle0' }),
      ]);

      const { users } = JSON.parse(await foundResponse.text());
      if (users.length < 2) throw new Error("Unable to find user follows list");
      // console.log(users, myUserId);
      return users.some(
        (user) =>
          String(user.pk) === String(myUserId) || user.username === myUsername
      ); // If they follow us, we will show at the top of the list
    } catch (err) {
      logger.error("Failed to check if user follows us", err);
      return undefined;
    }
  }
}
