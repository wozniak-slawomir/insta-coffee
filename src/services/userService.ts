import { inject, injectable } from "inversify";
import { GeneratorsService } from "./GeneratorsService.ts";
import { TYPES } from "../symbols.ts";
import { ChecksService } from "./checksService.ts";
import { PageService } from "./pageService.ts";
import { logger, shuffleArray, sleep } from "../utils.ts";
import { assert } from "@std/assert";
import { OptionsRepository } from "./optionsRepository.ts";
import { Database } from "./db.ts";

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

  async getFollowersOrFollowing({
    userId,
    getFollowers = false,
  }: {
    userId: string;
    getFollowers: boolean;
  }) {
    let users = [];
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

    const { id: userId } = await this.pageService.navigateToUserAndGetData(
      username,
    );

    const followersBatch = await this.generatorsService
      .getFollowersOrFollowingGenerator({
        userId,
        getFollowers: true,
      })
      .next();
    logger.log("User followers batch", followersBatch.value);

    for (const follower of followersBatch.value) {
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
    }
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

    await this.pageService.navigateToUserAndGetData(username);

    return; // Don't use until fixed

    logger.log(`Liking ${likeImagesMin}-${likeImagesMax} user images`);
    try {
      await page.exposeFunction("instautoSleep", sleep);
      await page.exposeFunction(
        "instautoLog",
        (...args) => console.log(...args),
      );
      await page.exposeFunction(
        "instautoOnImageLiked",
        async (href: string) => {
          await this.db.addLikedPhoto({
            username,
            href,
            time: new Date().getTime(),
          });
          dailyLikedPhotos.push(href);
        },
      );
    } catch (err) {
      // Ignore already exists error
    }

    await page.evaluate(likeCurrentUserImagesPageCode, {
      likeImagesMin,
      likeImagesMax,
      shouldLikeMedia,
    });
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
        await this.processUserFollowers(username, {
          maxFollowsPerUser,
          enableLikeImages,
          likeImagesMin,
          likeImagesMax,
        });

        await this.checksService.throttle();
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

  /* eslint-disable no-undef */
  async likeCurrentUserImagesPageCode({
    // @ts-expect-error
    likeImagesMin,
    // @ts-expect-error
    likeImagesMax,
    // @ts-expect-error
    shouldLikeMedia: shouldLikeMediaIn,
  }) {
    return; // Don't use until fixed

    const allImages = Array.from(document.getElementsByTagName("a")).filter(
      (el) => /instagram.com\/p\//.test(el.href),
    );

    const imagesShuffled = shuffleArray(allImages);

    const numImagesToLike = Math.floor(
      Math.random() * (likeImagesMax + 1 - likeImagesMin) + likeImagesMin,
    );

    instautoLog(`Liking ${numImagesToLike} image(s)`);

    const images = imagesShuffled.slice(0, numImagesToLike);

    if (images.length < 1) {
      instautoLog("No images to like");
      return;
    }

    for (const image of images) {
      image.click();

      await window.instautoSleep(3000);

      const dialog = document.querySelector("*[role=dialog]");

      if (!dialog) throw new Error("Dialog not found");

      const section = Array.from(dialog.querySelectorAll("section")).find(
        (s) =>
          s.querySelectorAll('*[aria-label="Like"]')[0] &&
          s.querySelectorAll('*[aria-label="Comment"]')[0],
      );

      if (!section) throw new Error("Like button section not found");

      const likeButtonChild = section.querySelectorAll(
        '*[aria-label="Like"]',
      )[0];

      if (!likeButtonChild) {
        throw new Error("Like button not found (aria-label)");
      }

      // eslint-disable-next-line no-inner-declarations
      function findClickableParent(el) {
        let elAt = el;
        while (elAt) {
          if (elAt.click) {
            return elAt;
          }
          elAt = elAt.parentElement;
        }
        return undefined;
      }

      const foundClickable = findClickableParent(likeButtonChild);

      if (!foundClickable) throw new Error("Like button not found");

      const instautoLog2 = instautoLog;

      // eslint-disable-next-line no-inner-declarations
      function likeImage() {
        if (
          shouldLikeMediaIn !== null &&
          typeof shouldLikeMediaIn === "function"
        ) {
          const presentation = dialog.querySelector(
            "article[role=presentation]",
          );
          const img = presentation.querySelector('img[alt^="Photo by "]');
          const video = presentation.querySelector('video[type="video/mp4"]');
          const mediaDesc = presentation.querySelector(
            "[role=menuitem] h2 ~ div",
          ).textContent;
          let mediaType;
          let src;
          let alt;
          let poster;
          if (img) {
            mediaType = "image";
            ({ src } = img);
            ({ alt } = img);
          } else if (video) {
            mediaType = "video";
            ({ poster } = video);
            ({ src } = video);
          } else {
            instautoLog2("Could not determin mediaType");
          }

          if (!shouldLikeMediaIn({ mediaType, mediaDesc, src, alt, poster })) {
            instautoLog2(
              `shouldLikeMedia returned false for ${image.href}, skipping`,
            );
            return;
          }
        }

        foundClickable.click();
        window.instautoOnImageLiked(image.href);
      }

      if (!Deno.env.get("DRY_RUN")) {
        likeImage();
      }

      await window.instautoSleep(3000);

      const closeButtonChild = document.querySelector(
        'svg[aria-label="Close"]',
      );

      if (!closeButtonChild) {
        throw new Error("Close button not found (aria-label)");
      }

      const closeButton = findClickableParent(closeButtonChild);

      if (!closeButton) throw new Error("Close button not found");

      closeButton.click();

      await window.instautoSleep(5000);
    }

    instautoLog("Done liking images");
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
