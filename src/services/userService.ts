import { inject, injectable } from "inversify";
import { GeneratorsService } from "./GeneratorsService.ts";
import { TYPES } from "../symbols.ts";
import { ChecksService } from "./checksService.ts";
import { PageService } from "./pageService.ts";
import {
  escapeXpathStr,
  getBackXDays,
  logger,
  shuffleArray,
  sleep,
} from "../utils.ts";
import { OptionsRepository } from "./optionsRepository.ts";
import { Database } from "./db.ts";
import { INSTAGRAM_URL } from "../const/const.ts";
import { MAX_ERRORS } from "../const/const.ts";
import { join } from "@std/path/join";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import {
  InstaCoffeeOptions,
  NotificationType,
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

  async getUsersWhoLikedContent({ contentId }: { contentId: string }) {
    const users: string[] = [];

    for await (
      const usersBatch of this.generatorsService
        .getUsersWhoLikedContentGenerator({ contentId })
    ) {
      users.push(...usersBatch);
    }

    return users;
  }

  async processUserFollowers(
    username: string,
    {
      maxFollowsPerUser = 20,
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
    let errorCount = 0;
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
              .followUserRespectingRestrictions(follower);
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
          errorCount++;
          logger.error(`Failed to process follower ${follower}`, err);
          await this.pageService.takeScreenshot();
          if (errorCount >= MAX_ERRORS) {
              logger.error("Too many errors, stopping");
              return;
          };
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
    let errorCount = 0;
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
        errorCount++;
        logger.error(
          "Failed to process user followers, continuing",
          username,
          err,
        );
        await this.pageService.takeScreenshot();
        if (errorCount >= MAX_ERRORS) {
          logger.error("Too many errors, stopping");
          return;
        }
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
  
    let userData;
    try {
      userData = await this.pageService.navigateToUserAndGetData(username);
      if (!userData) {
        throw new Error(`User ${username} was not found.`);
      }
    } catch (error) {
      logger.error(
        `Failed to retrieve user data for ${username}. Skipping unfollow operation.`,
        error
      );
      return 0;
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
  
    try {
      return await this.pageService.safelyUnfollowUserList(
        filteredFollowedUsers,
        limit,
        condition,
      );
    } catch (err) {
      logger.error("Error during unfollow operation", err);
      return 0;
    }
  }

  /**
   * Checks if a user follows the current user. If the current user's ID is not provided, it will be retrieved.
   */
  async doesUserFollowMe(username: string, myUserId?: string) {
    const { username: myUsername } = this.optionsRepository.getOptions();
    logger.info("Checking if user", username, "follows us");

    try {
      if (!myUserId) {
        const userData = await this.pageService.navigateToUserAndGetData(
          myUsername,
        );

        if (!userData) {
          throw new Error("Failed to get user data");
        }

        myUserId = userData.id;
      }

      const userData = await this.pageService.navigateToUserAndGetData(
        username,
      );

      if (!userData) {
        throw new Error("Failed to get user data");
      }

      const followingButton = await this.pageService.page.$(
        `::-p-xpath(//a[contains(@href, ${
          escapeXpathStr("/following/")
        }) and .//span[contains(text(), ${escapeXpathStr("following")})]])`,
      );
      if (!followingButton) throw new Error("Following button not found");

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
        this.pageService.tryPressButton(followingButton, "Following button"),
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

  async sentWelcomeMessage(username: string) {
    const message = await this.db.getWelcomeMessage(username);
    return !!message;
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

  /**
   * Sends direct messages to certain users based on their recent interactions.
   *
   * Filters events to only include users that were previously followed.
   * Checks if each user follows back before sending a message.
   */
  async sendDMToNewFollowers() {
    const { message } = this.optionsRepository.getOptions();
    if (!message) {
      logger.log("No message to send");
      return;
    }

    let events = await this.db.getEvents(getBackXDays(1));

    if (!events.length) {
      logger.log("No new events to send messages to");
      return;
    }

    const usersFollowed = await this.db.getPrevFollowedUsers();

    const eventsQualified = [
      NotificationType.comment,
      NotificationType.followed,
      NotificationType.post_like,
      NotificationType.story_like,
    ];

    // Only users that we followed should be DMed
    events = events.filter((event) =>
      usersFollowed.some((user) => user.username === event.username)
    ).filter((event) => eventsQualified.includes(Number(event.event_type)));

    for (const event of events) {
      if (await this.sentWelcomeMessage(event.username)) {
        logger.info(`Already sent message to user: ${event.username}`);
        continue;
      }

      logger.info(`Preparing to send message to user: ${event.username}`);
      const sent = await this.sendMessageToUser(event.username);
      if (sent) {
        await this.db.saveWelcomeMessage({
          username: event.username,
          time: new Date().getTime(),
        });
      } else {
        logger.error(
          `Failed to send message to user: ${event.username}, skipping`,
        );
      }
    }

    logger.info("Completed sending messages to new followers.");
  }
}
