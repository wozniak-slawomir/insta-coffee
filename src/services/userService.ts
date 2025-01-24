import { inject, injectable } from "inversify";
import { GeneratorsService } from "./GeneratorsService.ts";
import { TYPES } from "../symbols.ts";
import { ChecksService } from "./checksService.ts";
import { PageService } from "./pageService.ts";
import { logger, shuffleArray, sleep } from "../utils.ts";
import { assert } from "@std/assert";
import { OptionsRepository } from "./optionsRepository.ts";
import { Database } from "./db.ts";
import { INSTAGRAM_URL } from "../const.ts";
import { join } from "@std/path/join";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { InstagramBotOptions } from "../types.ts";

@injectable()
export class UserService {
  @inject(TYPES.GeneratorsService)
  private generatorsService: GeneratorsService;
  @inject(TYPES.ChecksService)
  private checksService: ChecksService;
  @inject(TYPES.PageService)
  private pageService: PageService;
  @inject(TYPES.OptionsRepository)
  private optionsRepository: OptionsRepository;
  @inject(TYPES.Database)
  private db: Database;

  async removeUserSensitiveData() {
    const options = this.optionsRepository.getOptions();
    logger.log(`Removing sensitive data for user ${options.username}`);

    if (!options.password) {
      logger.log("No sensitive data to remove");
      return;
    }

    const filePath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config/users.json",
    );
    const result = await fs.readFile(filePath);
    const users: InstagramBotOptions[] = JSON.parse(result.toString());

    const user = users.find((u) => u.username === options.username);

    if (!user) {
      throw new Error("User not found in users.json");
    }

    delete user.password;
    delete options.password;

    await fs.writeFile(filePath, JSON.stringify(users, null, 2));
    logger.log("Sensitive data removed");
  }

  async getFollowersOrFollowing({
    userId,
    getFollowers = false,
  }: {
    userId: string;
    getFollowers: boolean;
  }) {
    let users: string[] = [];
    for await (
      const usersBatch of this.generatorsService
        .getFollowersOrFollowingGenerator(
          {
            userId,
            getFollowers,
          },
        )
    ) {
      users = [...users, ...usersBatch];
    }
    return users;
  }

  getUsersWhoLikedContent({ contentId }: { contentId: string }) {
    return this.generatorsService.graphqlQueryUsers()({
      getResponseProp: (json) => json.data.shortcode_media.edge_liked_by,
      graphqlVariables: {
        shortcode: contentId,
        include_reel: true,
      },
      queryHash: "d5d763b1e2acf209d62d22d184488e57",
    });
  }

  async processUserFollowers(
    username: string,
    {
      maxFollowsPerUser = 5,
      enableLikeImages,
      likeImagesMin,
      likeImagesMax,
    }: {
      maxFollowsPerUser?: number;
      enableLikeImages?: boolean;
      likeImagesMin: number;
      likeImagesMax: number;
    },
  ) {
    const enableFollow = maxFollowsPerUser > 0;
    const { maxFollowsPerDay } = this.optionsRepository.getOptions();

    if (enableFollow) {
      logger.log(
        `Following up to ${maxFollowsPerUser} followers of ${username}`,
      );
    }
    if (enableLikeImages) {
      logger.log(
        `Liking images of up to ${likeImagesMax} followers of ${username}`,
      );
    }

    await this.checksService.throttle();

    let numFollowedForThisUser = 0;

    const userData = await this.pageService.navigateToUserAndGetData(
      username,
    );

    if (!userData) {
      logger.error("Failed to process user followers. User was not found.");
      return;
    }

    const { id: userId } = userData;

    const generator = await this.generatorsService
      .getFollowersOrFollowingGenerator({
        userId,
        getFollowers: true,
      });

    for await (const followers of generator) {
      for (const follower of followers) {
        await this.checksService.throttle();

        try {
          if (enableFollow && numFollowedForThisUser >= maxFollowsPerUser) {
            logger.log("Have reached followed limit for this user, stopping");
            return;
          }

          let didActuallyFollow = false;
          if (enableFollow) {
            didActuallyFollow = await this.pageService
              .followUserRespectingRestrictions({
                username: follower,
              });
          }
          if (didActuallyFollow) numFollowedForThisUser += 1;

          const didFailToFollow = enableFollow && !didActuallyFollow;

          if (enableLikeImages && !didFailToFollow) {
            await this.pageService.processStories(follower);

            // Note: throws error if user isPrivate
            await this.likeUserImages({
              username: follower,
              likeImagesMin,
              likeImagesMax,
            });
          }
        } catch (err) {
          logger.error(`Failed to process follower ${follower}`, err);
          await this.pageService.takeScreenshot();
          await sleep(20000);
        }

        const allFollowedNum = await this.db.getFollowedCountToday();
        if (allFollowedNum >= maxFollowsPerDay) {
          logger.log("Have reached daily follow limit, stopping");
          return;
        }
      }
    }
  }

  async saveStats() {
    const { username } = this.optionsRepository.getOptions();

    const graphqlUser = await this.pageService.navigateToUserAndGetData(
      username,
    );

    if (!graphqlUser) {
      logger.error("Failed to save stats. User was not found.");
      return;
    }

    const {
      edge_followed_by,
    } = graphqlUser;

    if (edge_followed_by.count) {
      logger.log(`Saving stats: ${edge_followed_by.count} followers`);
      await this.db.saveStats(edge_followed_by.count);
      return;
    }
    logger.error("Failed to save stats. No result.");
  }

  async likeUserImages({
    username,
    likeImagesMin,
    likeImagesMax,
  }: {
    username: string;
    likeImagesMin: number;
    likeImagesMax: number;
  }) {
    if (
      !likeImagesMin ||
      !likeImagesMax ||
      likeImagesMax < likeImagesMin ||
      likeImagesMin < 1
    ) {
      throw new Error("Invalid arguments");
    }

    await this.pageService.gotoUrl(`${INSTAGRAM_URL}/${username}/`);

    const posts = await this.pageService.page.$$(
      `a[href^="/${username}/p/"]`,
    );
    const reels = await this.pageService.page.$$(
      `a[href^="/${username}/reel/"]`,
    );
    const allImages = [...posts, ...reels];

    if (allImages.length < 1) {
      logger.log("No images to like");
      return;
    }

    const imagesShuffled = shuffleArray(allImages);

    const numImagesToLike = Math.floor(
      Math.random() * (likeImagesMax + 1 - likeImagesMin) + likeImagesMin,
    );

    logger.log(`Liking ${numImagesToLike} image(s)`);

    const images = imagesShuffled.slice(0, numImagesToLike);

    for (const image of images) {
      const { maxLikesPerDay } = this.optionsRepository.getOptions();
      const likeAmount = await this.db.getLikedCountToday();
      const exceededLikeLimit = likeAmount >= maxLikesPerDay;

      if (exceededLikeLimit) {
        logger.log("Have reached daily like limit, skipping liking images");
        return;
      }

      await this.pageService.tryPressButton(image, "post");

      await sleep(3000);

      const dialog = await this.pageService.page.$("*[role=dialog]");

      if (!dialog) throw new Error("Dialog not found");

      const clicked = await this.pageService.tryPressLikeButton(dialog);

      if (clicked) {
        await this.db.addLikedPhoto({
          username,
          href: this.pageService.page.url(),
          time: new Date().getTime(),
        });
        await sleep(3000);
      } else {
        logger.log("Like button not clicked, next photo");
      }

      await this.pageService.tryPressButton(
        await this.pageService.page.$(
          'svg[aria-label="Close"]',
        ),
        "close button",
      );
    }

    logger.log("Done liking images");
  }

  async processUsersFollowers({
    usersToFollowFollowersOf,
    maxFollowsTotal = 150,
    enableFollow = true,
    enableLikeImages = false,
    likeImagesMin = 1,
    likeImagesMax = 2,
  }: {
    usersToFollowFollowersOf: string[];
    maxFollowsTotal?: number;
    enableFollow?: boolean;
    enableLikeImages?: boolean;
    likeImagesMin?: number;
    likeImagesMax?: number;
  }) {
    const { maxFollowsPerDay } = this.optionsRepository.getOptions();
    // If maxFollowsTotal turns out to be lower than the user list size, slice off the user list
    const usersToFollowFollowersOfSliced = shuffleArray(
      usersToFollowFollowersOf,
    ).slice(0, maxFollowsTotal);

    const maxFollowsPerUser =
      enableFollow && usersToFollowFollowersOfSliced.length > 0
        ? Math.floor(maxFollowsTotal / usersToFollowFollowersOfSliced.length)
        : 0;

    if (
      maxFollowsPerUser === 0 &&
      (!enableLikeImages || likeImagesMin < 1 || likeImagesMax < 1)
    ) {
      logger.warn("Nothing to follow or like");
      return;
    }

    for (const username of usersToFollowFollowersOfSliced) {
      try {
        const allFollowedNum = await this.db.getFollowedCountToday();
        if (allFollowedNum >= maxFollowsPerDay) {
          logger.log("Have reached daily follow limit, stopping");
          return;
        }

        await this.processUserFollowers(username, {
          maxFollowsPerUser,
          enableLikeImages,
          likeImagesMin,
          likeImagesMax,
        });
      } catch (err) {
        logger.error(
          "Failed to process user followers, continuing",
          username,
          err,
        );
        await this.pageService.takeScreenshot();
        await sleep(60 * 1000);
      }
    }
  }

  async unfollowOldFollowed({ ageInDays, limit } = {}) {
    assert(ageInDays);

    logger.log(
      `Unfollowing currently followed users who were auto-followed more than ${ageInDays} days ago (limit ${limit})...`,
    );
    const { username, excludeUsers } = this.optionsRepository.getOptions();
    const { id: userId } = await this.pageService.navigateToUserAndGetData(
      username,
    );

    const followingUsersGenerator = this.generatorsService
      .getFollowersOrFollowingGenerator({
        userId,
        getFollowers: false,
      });

    const condition = async (username: string) => {
      return (
        (await this.db.getPrevFollowedUser(username)) &&
        !excludeUsers.includes(username) &&
        (new Date().getTime() -
                (await this.db.getPrevFollowedUser(username)).time) /
              (1000 * 60 * 60 * 24) >
          ageInDays
      );
    };

    return await this.pageService.safelyUnfollowUserList(
      followingUsersGenerator,
      limit,
      condition,
    );
  }

  async unfollowNonMutualFollowers({ limit } = {}) {
    logger.log(`Unfollowing non-mutual followers (limit ${limit})...`);
    const { username, excludeUsers } = this.optionsRepository.getOptions();
    const { id: userId } = await this.pageService.navigateToUserAndGetData(
      username,
    );
    /* const allFollowers = await getFollowersOrFollowing({
      userId: myUserId,
      getFollowers: true,
    }); */
    const allFollowingGenerator = this.generatorsService
      .getFollowersOrFollowingGenerator({
        userId,
        getFollowers: false,
      });

    const condition = async (username: string) => {
      // if (allFollowers.includes(u)) return false; // Follows us
      if (excludeUsers.includes(username)) return false; // User is excluded by exclude list
      if (await this.checksService.haveRecentlyFollowedUser(username)) {
        logger.log(`Have recently followed user ${username}, skipping`);
        return false;
      }

      const followsMe = await this.pageService.doesUserFollowMe(
        username,
        userId,
      );
      logger.info("User follows us?", followsMe);
      return followsMe === false;
    };

    return this.pageService.safelyUnfollowUserList(
      allFollowingGenerator,
      limit,
      condition,
    );
  }
}
