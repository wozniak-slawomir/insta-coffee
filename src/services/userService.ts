import { inject, injectable } from "inversify";
import { GeneratorsService } from "./GeneratorsService.ts";
import { TYPES } from "../symbols.ts";
import { ChecksService } from "./checksService.ts";
import { PageService } from "./pageService.ts";
import { escapeXpathStr, logger, shuffleArray, sleep } from "../utils.ts";
import { OptionsRepository } from "./optionsRepository.ts";
import { Database } from "./db.ts";
import { INSTAGRAM_URL } from "../const.ts";
import { join } from "@std/path/join";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import {
  FollowedUser,
  InstaCoffeeOptions,
  UnfollowedUser,
  UserData,
  UserFollowingProfile,
} from "../types.ts";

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
    const users: InstaCoffeeOptions[] = JSON.parse(result.toString());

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

  // See https://github.com/timgrossmann/InstaPy/pull/2345
  // https://github.com/timgrossmann/InstaPy/issues/2355
  async unfollowUser(username: string) {
    await this.pageService.goToUser(username);
    logger.log(`Unfollowing user ${username}`);

    const res: UnfollowedUser = {
      username,
      time: new Date().getTime(),
      no_action_taken: 0,
    };

    const elementHandle = await this.pageService.findUnfollowButton();
    if (!elementHandle) {
      const elementHandle2 = await this.pageService.findFollowButton();
      if (elementHandle2) {
        logger.log("User has been unfollowed already");
        res.no_action_taken = 1;
      } else {
        logger.log("Failed to find unfollow button");
        res.no_action_taken = 1;
      }
    }

    if (elementHandle) {
      await this.pageService.tryPressButton(elementHandle, "Unfollow button");
      await sleep(1000);
      const confirmHandle = await this.pageService.findUnfollowConfirmButton();
      if (confirmHandle) {
        await this.pageService.tryPressButton(
          confirmHandle,
          "Confirm unfollow button",
        );
      }

      await sleep(5000);

      await this.pageService.checkActionBlocked();

      const elementHandle2 = await this.pageService.findFollowButton();
      if (!elementHandle2) {
        throw new Error("Unfollow button did not change state");
      }
    }

    await this.db.addPrevUnfollowedUser(res);

    await sleep(1000);

    return res;
  }

  async followUser(username: string) {
    await this.pageService.goToUser(username);
    const elementHandle = await this.pageService.findFollowButton();

    if (!elementHandle) {
      if (await this.pageService.findUnfollowButton()) {
        logger.log("We are already following this user");
        await sleep(5000);

        return false;
      }

      throw new Error("Follow button not found");
    }

    logger.log(`Following user ${username}`);

    if (!Deno.env.get("DRY_RUN")) {
      await elementHandle.click();
      await sleep(5000);

      await this.pageService.checkActionBlocked();

      const elementHandle2 = await this.pageService.findUnfollowButton();

      // Don't want to retry this user over and over in case there is an issue https://github.com/mifi/instauto/issues/33#issuecomment-723217177
      const entry: FollowedUser = {
        username,
        time: new Date().getTime(),
        failed: elementHandle2 ? 0 : 1,
      };

      await this.db.addPrevFollowedUser(entry);

      if (!elementHandle2) {
        logger.log("Button did not change state - Sleeping 1 min");
        await this.pageService.takeScreenshot();
        await sleep(60000);
        throw new Error("Button did not change state");
      }
    }

    await sleep(1000);
    return true;
  }

  safelyUnfollowUserList = async (
    usersToUnfollow: FollowedUser[],
    limit: number,
    condition: (username: string) => Promise<boolean>,
  ) => {
    logger.log("Unfollowing users, up to limit", limit);

    let peopleProcessed = 0; // Number of people processed
    let peopleUnfollowed = 0; // Number of people actually unfollowed (button pressed)

    for (const user of usersToUnfollow) {
      if (await condition(user.username)) {
        try {
          const userFound = await this.pageService.goToUser(user.username);

          if (!userFound) {
            // to avoid repeatedly unfollowing failed users, flag them as already unfollowed
            logger.log("User not found for unfollow");
            await this.db.addPrevUnfollowedUser({
              username: user.username,
              time: new Date().getTime(),
              no_action_taken: 1,
            });
            await sleep(3000);
          } else {
            const { no_action_taken } = await this.unfollowUser(user.username);

            if (no_action_taken) {
              await sleep(3000);
            } else {
              await sleep(15000);
              peopleUnfollowed += 1;
            }
          }

          peopleProcessed += 1;
          logger.log(
            `Have now unfollowed (or tried to unfollow) ${peopleProcessed} users`,
          );

          if (limit && peopleUnfollowed >= limit) {
            logger.log(`Have unfollowed limit of ${limit}, stopping`);
            return peopleUnfollowed;
          }

          await this.checksService.throttle();
        } catch (err) {
          logger.error("Failed to unfollow, continuing with next", err);
        }
      }
    }

    logger.log("Done with unfollowing", peopleProcessed, peopleUnfollowed);

    return peopleUnfollowed;
  };

  shouldFollowUser(
    username: string,
    data: UserData,
  ) {
    const {
      followUserMaxFollowers,
      followUserMaxFollowing,
      followUserMinFollowers,
      followUserMinFollowing,
      followUserMaxPosts,
      followUserMinPosts,
      followUserRatioMax,
      followUserRatioMin,
      shouldFollowUser: customShouldFollowUser,
      skipPrivate,
      blacklist,
    } = this.optionsRepository.getOptions();

    const {
      edge_followed_by: { count: followedByCount },
      edge_follow: { count: followsCount },
      is_private: isPrivate,
      is_verified: isVerified,
      is_business_account: isBusinessAccount,
      is_professional_account: isProfessionalAccount,
      full_name: fullName,
      biography,
      profile_pic_url_hd: profilePicUrlHd,
      external_url: externalUrl,
      business_category_name: businessCategoryName,
      category_name: categoryName,
      edge_owner_to_timeline_media: { count: postsCount },
    } = data;

    const ratio = followedByCount / (followsCount || 1);

    if (isPrivate && skipPrivate) {
      logger.log("User is private, skipping");
      return false;
    }
    if (
      (followUserMaxFollowers != null &&
        followedByCount > followUserMaxFollowers) ||
      (followUserMaxFollowing != null &&
        followsCount > followUserMaxFollowing) ||
      (followUserMinFollowers != null &&
        followedByCount < followUserMinFollowers) ||
      (followUserMinFollowing != null && followsCount < followUserMinFollowing)
    ) {
      logger.log(
        "User has too many or too few followers or following, skipping.",
        "followedByCount:",
        followedByCount,
        "followsCount:",
        followsCount,
      );
      return false;
    }
    if (
      (followUserRatioMax != null && ratio > followUserRatioMax) ||
      (followUserRatioMin != null && ratio < followUserRatioMin)
    ) {
      logger.log(
        "User has too many followers compared to follows or opposite, skipping",
      );
      return false;
    }
    if (
      followUserMaxPosts != null && postsCount > followUserMaxPosts ||
      followUserMinPosts != null && postsCount < followUserMinPosts
    ) {
      logger.log("User has too many or too few posts, skipping");
      return false;
    }
    if (
      typeof customShouldFollowUser === "function" &&
      customShouldFollowUser({
          username,
          isVerified,
          isBusinessAccount,
          isProfessionalAccount,
          fullName,
          biography,
          profilePicUrlHd,
          externalUrl,
          businessCategoryName,
          categoryName,
        }) === false
    ) {
      logger.log(
        `Custom follow logic returned false for ${username}, skipping`,
      );
      return false;
    }

    if (
      blacklist.some((b) => biography.includes(b)) ||
      blacklist.some((b) => username.includes(b)) ||
      blacklist.some((b) => fullName.includes(b))
    ) {
      logger.log("User has blacklisted keywords in profile, skipping");
      return false;
    }

    return true;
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
            didActuallyFollow = await this.followUserRespectingRestrictions(
              follower,
            );
          }
          if (didActuallyFollow) numFollowedForThisUser += 1;

          const didFailToFollow = enableFollow && !didActuallyFollow;

          if (enableLikeImages && !didFailToFollow) {
            await this.pageService.processStories({
              follower,
              numberOfStoriesToLike: 1,
            });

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

  async sendMessageToUser(username: string): Promise<boolean> {
    try {
      // Navigate to the user's account
      await this.pageService.goToUser(username);
      logger.log(`Navigated to ${username}'s account`);

      // Wait for the page to load and locate the "Message" button
      const writeButton = await this.pageService.page.waitForSelector(
        `div::-p-text(${escapeXpathStr("Message")})`,
      );
      await this.pageService.tryPressButton(writeButton, "Write button");
      logger.log("Entered the message page for", username);

      // Turning off notifications
      await this.pageService.tryTurnOffNotifications();

      // Wait for the message input to appear
      const messageInput = await this.pageService.page.waitForSelector(
        'div[role="textbox"]',
      );
      if (!messageInput) {
        throw new Error("Message input not found");
      }
      await this.pageService.tryPressButton(messageInput, "Message input");

      // Type the message
      const message = this.optionsRepository.getMessage();
      await messageInput.type(message, { delay: 100 });

      // Locate and click the send button
      const sendButton = await this.pageService.page.$(
        `div::-p-text(${escapeXpathStr("Send")})`,
      );
      if (!sendButton) {
        throw new Error("Send button not found");
      }
      await this.pageService.tryPressButton(sendButton, "Send button");
      logger.log("Message sent successfully");

      return true;
    } catch (error) {
      console.error("Error sending message:", error);
      return false;
    }
  }

  safelyFollowUserList = async ({
    users,
    limit,
  }: {
    users: string[];
    skipPrivate?: boolean;
    limit: number;
  }) => {
    logger.log("Following users, up to limit", limit);

    for (const username of users) {
      await this.checksService.throttle();

      try {
        await this.followUserRespectingRestrictions(username);
      } catch (err) {
        logger.error(`Failed to follow user ${username}, continuing`, err);
        await this.pageService.takeScreenshot();
        await sleep(20000);
      }
    }
  };

  async followUserRespectingRestrictions(username: string) {
    if (await this.db.getPrevFollowedUser(username)) {
      logger.log("Skipping already followed user", username);
      return false;
    }

    const graphqlUser = await this.pageService.navigateToUserAndGetData(
      username,
    );

    if (!graphqlUser) {
      logger.error("Failed to get user data, skipping", username);
      return false;
    }

    const shouldFollowUser = this.shouldFollowUser(username, graphqlUser);

    if (!shouldFollowUser) {
      return false;
    }

    const followed = await this.followUser(username);

    await sleep(30000);
    await this.checksService.throttle();

    return followed;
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

  /**
   * Unfollows non-mutual followers up to a specified limit.
   *
   * This function retrieves the current user's followers and unfollows users who do not follow back,
   * excluding users specified in the exclude list and users who have been recently followed.
   *
   * @param {number} [limit=10] - The maximum number of non-mutual followers to unfollow. Default is 10.
   * @returns {Promise<number>} - A promise that resolves when the unfollow operation is complete.
   * @throws {Error} - Throws an error if the user data cannot be retrieved.
   */
  async unfollowNonMutualFollowers(limit = 10) {
    logger.log(`Unfollowing non-mutual followers (limit ${limit})...`);
    const { username, excludeUsers } = this.optionsRepository.getOptions();
    const userData = await this.pageService.navigateToUserAndGetData(username);

    if (!userData) {
      throw new Error(
        "Failed to unfollow non-mutual followers. User was not found.",
      );
    }

    const condition = async (conditionUsername: string) => {
      if (excludeUsers.includes(conditionUsername)) return false; // User is excluded by exclude list
      if (
        await this.checksService.haveRecentlyFollowedUser(conditionUsername)
      ) {
        logger.log(
          `Have recently followed user ${conditionUsername}, skipping`,
        );
        return false;
      }

      const followsMe = await this.doesUserFollowMe(
        conditionUsername,
        userData.id,
      );
      logger.info("User follows us?", followsMe);

      return followsMe === false;
    };

    const followedUsers = await this.db.getPrevFollowedUsers();
    const unfollowedUsers = await this.db.getPrevUnfollowedUsers();

    const filteredFollowedUsers = followedUsers.filter(
      (f) => !unfollowedUsers.some((u) => u.username === f.username),
    );

    return this.safelyUnfollowUserList(
      filteredFollowedUsers,
      limit,
      condition,
    );
  }

  async doesUserFollowMe(username: string, myUserId: string) {
    const { username: myUsername } = this.optionsRepository.getOptions();
    try {
      logger.info("Checking if user", username, "follows us");
      const userData = await this.pageService.navigateToUserAndGetData(
        username,
      );

      if (!userData) {
        throw new Error("Failed to get user data");
      }

      const elementHandles = await this.pageService.page.$(
        `a::-p-text(${escapeXpathStr("following")})[href*='/following']`,
      );
      if (!elementHandles) throw new Error("Following button not found");

      const [foundResponse] = await Promise.all([
        this.pageService.page.waitForResponse((response) => {
          const request = response.request();
          return (
            request.method() === "GET" &&
            new RegExp(
              `instagram.com/api/v1/friendships/${userData.id}/following/`,
            ).test(request.url())
          );
        }),
        this.pageService.tryPressButton(elementHandles, "Following button"),
      ]);

      const { users }: { users: UserFollowingProfile[] } = JSON.parse(
        await foundResponse.text(),
      );
      if (users.length < 2) throw new Error("Unable to find user follows list");

      return users.some(
        (user) =>
          String(user.pk) === String(myUserId) || user.username === myUsername,
      ); // If they follow us, we will show at the top of the list
    } catch (err) {
      logger.error("Failed to check if user follows us", err);
      return undefined;
    }
  }
}
