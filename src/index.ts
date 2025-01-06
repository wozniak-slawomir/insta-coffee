import { InstagramBotOptions } from "./types.ts";
import { assert } from "@std/assert";
import UserAgent from "user-agents";
import {
  escapeXpathStr,
  logger,
  shuffleArray,
  sleep,
  sleepFixed,
} from "./utils.ts";
import { PageService } from "./services/pageService.ts";
import { INSTAGRAM_URL } from "./const.ts";
import { CookieService } from "./services/cookieService.ts";
import { Database } from "./services/db.ts";
import { FollowedUser } from "./types.ts";
import { UnfollowedUser } from "./types.ts";
import { inject, injectable } from "inversify";
import { TYPES } from "./symbols.ts";

const botWorkShiftHours = 16;

const dayMs = 24 * 60 * 60 * 1000;
const hourMs = 60 * 60 * 1000;

@injectable()
export class App {
  @inject(TYPES.Database) private db: Database;
  @inject(TYPES.PageService) private pageService: PageService;
  @inject(TYPES.CookieService) private cookieService: CookieService;

  async run(options: InstagramBotOptions) {
    const {
      username: myUsername,
      password,
      enableCookies = true,

      randomizeUserAgent = true,
      userAgent,

      maxFollowsPerHour = 20,
      maxFollowsPerDay = 150,

      maxLikesPerDay = 50,

      followUserRatioMin = 0.2,
      followUserRatioMax = 4.0,
      followUserMaxFollowers = null,
      followUserMaxFollowing = null,
      followUserMinFollowers = null,
      followUserMinFollowing = null,

      shouldFollowUser = null,
      shouldLikeMedia = null,

      dontUnfollowUntilTimeElapsed = 3 * 24 * 60 * 60 * 1000,

      excludeUsers = [],
    } = options;

    assert(
      maxFollowsPerHour * botWorkShiftHours >= maxFollowsPerDay,
      "Max follows per hour too low compared to max follows per day"
    );

    const userDataCache = {};
    const dailyFollowedUsers: string[] = [];
    const dailyLikedPhotos: string[] = [];
    const dailyUnfollowedUsers: string[] = [];

    const checkReachedFollowedUserDayLimit = async () => {
      if (
        (await this.db.getNumFollowedUsersThisTimeUnit(dayMs)) >=
        maxFollowsPerDay
      ) {
        logger.log("Have reached daily follow/unfollow limit.");
        // await sleep(10 * 60 * 1000);
      }
    };

    const checkReachedFollowedUserHourLimit = async () => {
      if (
        (await this.db.getNumFollowedUsersThisTimeUnit(hourMs)) >=
        maxFollowsPerHour
      ) {
        logger.log("Have reached hourly follow rate limit.");
        // await sleep(10 * 60 * 1000);
      }
    };

    const checkReachedLikedUserDayLimit = async () => {
      if ((await this.db.getNumLikesThisTimeUnit(dayMs)) >= maxLikesPerDay) {
        logger.log("Have reached daily like rate limit.");
        // await sleep(10 * 60 * 1000);
      }
    };

    async function throttle() {
      await checkReachedFollowedUserDayLimit();
      await checkReachedFollowedUserHourLimit();
      await checkReachedLikedUserDayLimit();
    }

    const haveRecentlyFollowedUser = async (username: string) => {
      const followedUserEntry = await this.db.getPrevFollowedUser(username);
      if (!followedUserEntry) return false; // We did not previously follow this user, so don't know
      return (
        new Date().getTime() - followedUserEntry.time <
        dontUnfollowUntilTimeElapsed
      );
    };

    const navigateToUserAndGetData = async (username: string) => {
      const cachedUserData = userDataCache[username];

      if (this.pageService.isAlreadyOnUserPage(username)) {
        // assume we have data
        return cachedUserData;
      }

      if (cachedUserData != null) {
        // if we already have userData, just navigate
        await this.pageService.navigateToUserWithCheck(username);
        return cachedUserData;
      }

      const getUserDataFromPage = async () => {
        // https://github.com/mifi/instauto/issues/115#issuecomment-1199335650
        // to test in browser: document.getElementsByTagName('html')[0].innerHTML.split('\n');
        try {
          const body = await this.pageService.page.content();
          for (let q of body.split(/\r?\n/)) {
            if (q.includes("edge_followed_by")) {
              // eslint-disable-next-line prefer-destructuring
              q = q.split(",[],[")[1];
              // eslint-disable-next-line prefer-destructuring
              q = q.split("]]]")[0];
              q = JSON.parse(q);
              // eslint-disable-next-line no-underscore-dangle
              q = q.data.__bbox.result.response;
              q = q.replace(/\\/g, "");
              q = JSON.parse(q);
              return q.data.user;
            }
          }
        } catch (err) {
          logger.warn(
            `Unable to get user data from page (${err.name}) - This is normal`
          );
        }
        return undefined;
      };

      // intercept special XHR network request that fetches user's data and store it in a cache
      // TODO fallback to DOM to get user ID if this request fails?
      // https://github.com/mifi/SimpleInstaBot/issues/125#issuecomment-1145354294
      const getUserDataFromInterceptedRequest = async () => {
        const t = setTimeout(async () => {
          logger.log("Unable to intercept request, will send manually");
          try {
            await this.pageService.page.evaluate(async (username2) => {
              const response = await window.fetch(
                `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(
                  username2.toLowerCase()
                )}`,
                {
                  mode: "cors",
                  credentials: "include",
                  headers: { "x-ig-app-id": "936619743392459" },
                }
              );
              await response.json(); // else it will not finish the request
            }, username);
            // todo `https://i.instagram.com/api/v1/users/${userId}/info/`
            // https://www.javafixing.com/2022/07/fixed-can-get-instagram-profile-picture.html?m=1
          } catch (err) {
            logger.error("Failed to manually send request", err);
          }
        }, 5000);

        try {
          const [foundResponse] = await Promise.all([
            this.pageService.page.waitForResponse(
              (response) => {
                const request = response.request();
                return (
                  request.method() === "GET" &&
                  new RegExp(
                    `https:\\/\\/i\\.instagram\\.com\\/api\\/v1\\/users\\/web_profile_info\\/\\?username=${encodeURIComponent(
                      username.toLowerCase()
                    )}`
                  ).test(request.url())
                );
              },
              { timeout: 30000 }
            ),
            this.pageService.navigateToUserWithCheck(username),
            // page.waitForNavigation({ waitUntil: 'networkidle0' }),
          ]);

          const json = JSON.parse(await foundResponse.text());
          return json.data.user;
        } finally {
          clearTimeout(t);
        }
      };

      logger.log("Trying to get user data from HTML");

      await this.pageService.navigateToUserWithCheck(username);
      let userData = await getUserDataFromPage();
      if (userData) {
        userDataCache[username] = userData;
        return userData;
      }

      logger.log("Need to intercept network request to get user data");

      // works for old accounts only:
      userData = await getUserDataFromInterceptedRequest();
      if (userData) {
        userDataCache[username] = userData;
        return userData;
      }

      return undefined;
    };

    const followUser = async (username) => {
      await navigateToUserAndGetData(username);
      const elementHandle = await this.pageService.findFollowButton();

      if (!elementHandle) {
        if (await this.pageService.findUnfollowButton()) {
          logger.log("We are already following this user");
          await sleep(5000);
          return;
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
        dailyFollowedUsers.push(username);

        if (!elementHandle2) {
          logger.log("Button did not change state - Sleeping 1 min");
          await this.pageService.takeScreenshot();
          await sleep(60000);
          throw new Error("Button did not change state");
        }
      }

      await sleep(1000);
    };

    // See https://github.com/timgrossmann/InstaPy/pull/2345
    // https://github.com/timgrossmann/InstaPy/issues/2355
    const unfollowUser = async (username: string) => {
      await navigateToUserAndGetData(username);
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

      if (!Deno.env.get("DRY_RUN")) {
        if (elementHandle) {
          await elementHandle.click();
          await sleep(1000);
          const confirmHandle =
            await this.pageService.findUnfollowConfirmButton();
          if (confirmHandle) await confirmHandle.click();

          await sleep(5000);

          await this.pageService.checkActionBlocked();

          const elementHandle2 = await this.pageService.findFollowButton();
          if (!elementHandle2)
            throw new Error("Unfollow button did not change state");
        }

        await this.db.addPrevUnfollowedUser(res);
        dailyUnfollowedUsers.push(username);
      }

      await sleep(1000);

      return res;
    };

    const graphqlQueryUsers = async function* ({
      queryHash,
      getResponseProp,
      graphqlVariables: graphqlVariablesIn,
    }) {
      const graphqlUrl = `${INSTAGRAM_URL}/graphql/query/?query_hash=${queryHash}`;

      const graphqlVariables = {
        first: Deno.env.get("FOLLOWERS_BATCH_AMOUNT") ?? 20,
        ...graphqlVariablesIn,
      };

      const outUsers = [];

      let hasNextPage = true;
      let i = 0;

      while (hasNextPage) {
        const url = `${graphqlUrl}&variables=${JSON.stringify(
          graphqlVariables
        )}`;
        // logger.log(url);
        await page.goto(url);
        const json = await this.pageService.getPageJson();

        const subProp = getResponseProp(json);
        const pageInfo = subProp.page_info;
        const { edges } = subProp;

        const ret = [];
        edges.forEach((e) => ret.push(e.node.username));

        graphqlVariables.after = pageInfo.end_cursor;
        hasNextPage = pageInfo.has_next_page;
        i += 1;

        if (hasNextPage) {
          logger.log(`Has more pages (current ${i})`);
          // await sleep(300);
        }

        yield ret;
      }

      return outUsers;
    }.bind(this);

    function getFollowersOrFollowingGenerator({
      userId,
      getFollowers = false,
    }) {
      return graphqlQueryUsers({
        getResponseProp: (json) =>
          json.data.user[getFollowers ? "edge_followed_by" : "edge_follow"],
        graphqlVariables: { id: userId },
        queryHash: getFollowers
          ? "37479f2b8209594dde7facb0d904896a"
          : "58712303d941c6855d4e888c5f0cd22f",
      });
    }

    async function getFollowersOrFollowing({ userId, getFollowers = false }) {
      let users = [];
      for await (const usersBatch of getFollowersOrFollowingGenerator({
        userId,
        getFollowers,
      })) {
        users = [...users, ...usersBatch];
      }
      return users;
    }

    function getUsersWhoLikedContent({ contentId }) {
      return graphqlQueryUsers({
        getResponseProp: (json) => json.data.shortcode_media.edge_liked_by,
        graphqlVariables: {
          shortcode: contentId,
          include_reel: true,
        },
        queryHash: "d5d763b1e2acf209d62d22d184488e57",
      });
    }

    /* eslint-disable no-undef */
    async function likeCurrentUserImagesPageCode({
      likeImagesMin,
      likeImagesMax,
      shouldLikeMedia: shouldLikeMediaIn,
    }) {
      const allImages = Array.from(document.getElementsByTagName("a")).filter(
        (el) => /instagram.com\/p\//.test(el.href)
      );

      const imagesShuffled = shuffleArray(allImages);

      const numImagesToLike = Math.floor(
        Math.random() * (likeImagesMax + 1 - likeImagesMin) + likeImagesMin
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
            s.querySelectorAll('*[aria-label="Comment"]')[0]
        );

        if (!section) throw new Error("Like button section not found");

        const likeButtonChild = section.querySelectorAll(
          '*[aria-label="Like"]'
        )[0];

        if (!likeButtonChild)
          throw new Error("Like button not found (aria-label)");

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
              "article[role=presentation]"
            );
            const img = presentation.querySelector('img[alt^="Photo by "]');
            const video = presentation.querySelector('video[type="video/mp4"]');
            const mediaDesc = presentation.querySelector(
              "[role=menuitem] h2 ~ div"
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

            if (
              !shouldLikeMediaIn({ mediaType, mediaDesc, src, alt, poster })
            ) {
              instautoLog2(
                `shouldLikeMedia returned false for ${image.href}, skipping`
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
          'svg[aria-label="Close"]'
        );

        if (!closeButtonChild)
          throw new Error("Close button not found (aria-label)");

        const closeButton = findClickableParent(closeButtonChild);

        if (!closeButton) throw new Error("Close button not found");

        closeButton.click();

        await window.instautoSleep(5000);
      }

      instautoLog("Done liking images");
    }
    /* eslint-enable no-undef */

    const likeUserImages = async ({
      username,
      likeImagesMin,
      likeImagesMax,
    } = {}) => {
      if (
        !likeImagesMin ||
        !likeImagesMax ||
        likeImagesMax < likeImagesMin ||
        likeImagesMin < 1
      )
        throw new Error("Invalid arguments");

      await navigateToUserAndGetData(username);

      return;

      logger.log(`Liking ${likeImagesMin}-${likeImagesMax} user images`);
      try {
        await page.exposeFunction("instautoSleep", sleep);
        await page.exposeFunction("instautoLog", (...args) =>
          console.log(...args)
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
          }
        );
      } catch (err) {
        // Ignore already exists error
      }

      await page.evaluate(likeCurrentUserImagesPageCode, {
        likeImagesMin,
        likeImagesMax,
        shouldLikeMedia,
      });
    };

    const followUserRespectingRestrictions = async ({
      username,
      skipPrivate = false,
    }) => {
      if (await this.db.getPrevFollowedUser(username)) {
        logger.log("Skipping already followed user", username);
        return false;
      }

      const graphqlUser = await navigateToUserAndGetData(username);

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
      } = graphqlUser;

      // logger.log('followedByCount:', followedByCount, 'followsCount:', followsCount);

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
        (followUserMinFollowing != null &&
          followsCount < followUserMinFollowing)
      ) {
        logger.log(
          "User has too many or too few followers or following, skipping.",
          "followedByCount:",
          followedByCount,
          "followsCount:",
          followsCount
        );
        return false;
      }
      if (
        (followUserRatioMax != null && ratio > followUserRatioMax) ||
        (followUserRatioMin != null && ratio < followUserRatioMin)
      ) {
        logger.log(
          "User has too many followers compared to follows or opposite, skipping"
        );
        return false;
      }
      if (
        shouldFollowUser !== null &&
        typeof shouldFollowUser === "function" &&
        !shouldFollowUser({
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
        }) === true
      ) {
        logger.log(
          `Custom follow logic returned false for ${username}, skipping`
        );
        return false;
      }

      await followUser(username);

      await sleep(30000);
      await throttle();

      return true;
    };

    const processUserFollowers = async (
      username,
      {
        maxFollowsPerUser = 5,
        enableLikeImages,
        likeImagesMin,
        likeImagesMax,
      } = {}
    ) => {
      const enableFollow = maxFollowsPerUser > 0;

      if (enableFollow)
        logger.log(
          `Following up to ${maxFollowsPerUser} followers of ${username}`
        );
      if (enableLikeImages)
        logger.log(
          `Liking images of up to ${likeImagesMax} followers of ${username}`
        );

      await throttle();

      let numFollowedForThisUser = 0;

      const { id: userId } = await navigateToUserAndGetData(username);

      const followersBatch = await getFollowersOrFollowingGenerator({
        userId,
        getFollowers: true,
      }).next();
      logger.log("User followers batch", followersBatch.value);

      for (const follower of followersBatch.value) {
        await throttle();

        try {
          if (enableFollow && numFollowedForThisUser >= maxFollowsPerUser) {
            logger.log("Have reached followed limit for this user, stopping");
            return;
          }

          let didActuallyFollow = false;
          if (enableFollow)
            didActuallyFollow = await followUserRespectingRestrictions({
              username: follower,
            });
          if (didActuallyFollow) numFollowedForThisUser += 1;

          const didFailToFollow = enableFollow && !didActuallyFollow;

          if (enableLikeImages && !didFailToFollow) {
            // Note: throws error if user isPrivate
            await likeUserImages({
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
    };

    const processUsersFollowers = async ({
      usersToFollowFollowersOf,
      maxFollowsTotal = 150,
      skipPrivate = false,
      enableFollow = true,
      enableLikeImages = false,
      likeImagesMin = 1,
      likeImagesMax = 2,
    }) => {
      // If maxFollowsTotal turns out to be lower than the user list size, slice off the user list
      const usersToFollowFollowersOfSliced = shuffleArray(
        usersToFollowFollowersOf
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
          await processUserFollowers(username, {
            maxFollowsPerUser,
            skipPrivate,
            enableLikeImages,
            likeImagesMin,
            likeImagesMax,
          });

          await throttle();
        } catch (err) {
          logger.error(
            "Failed to process user followers, continuing",
            username,
            err
          );
          await this.pageService.takeScreenshot();
          await sleep(60 * 1000);
        }
      }
    };

    const safelyUnfollowUserList = async (
      usersToUnfollow,
      limit,
      condition = async (username: string) => await true
    ) => {
      logger.log("Unfollowing users, up to limit", limit);

      let i = 0; // Number of people processed
      let j = 0; // Number of people actually unfollowed (button pressed)

      for await (const listOrUsername of usersToUnfollow) {
        // backward compatible:
        const list = Array.isArray(listOrUsername)
          ? listOrUsername
          : [listOrUsername];

        for (const username of list) {
          if (await condition(username)) {
            try {
              const userFound = await this.pageService.navigateToUser(username);

              if (!userFound) {
                // to avoid repeatedly unfollowing failed users, flag them as already unfollowed
                logger.log("User not found for unfollow");
                await this.db.addPrevUnfollowedUser({
                  username,
                  time: new Date().getTime(),
                  no_action_taken: 1,
                });
                dailyUnfollowedUsers.push(username);
                await sleep(3000);
              } else {
                const { no_action_taken } = await unfollowUser(username);

                if (no_action_taken) {
                  await sleep(3000);
                } else {
                  await sleep(15000);
                  j += 1;

                  if (j % 10 === 0) {
                    logger.log(
                      "Have unfollowed 10 users since last break. Taking a break"
                    );
                    await sleep(10 * 60 * 1000, 0.1);
                  }
                }
              }

              i += 1;
              logger.log(
                `Have now unfollowed (or tried to unfollow) ${i} users`
              );

              if (limit && j >= limit) {
                logger.log(`Have unfollowed limit of ${limit}, stopping`);
                return j;
              }

              await throttle();
            } catch (err) {
              logger.error("Failed to unfollow, continuing with next", err);
            }
          }
        }
      }

      logger.log("Done with unfollowing", i, j);

      return j;
    };

    const safelyFollowUserList = async ({ users, skipPrivate, limit }) => {
      logger.log("Following users, up to limit", limit);

      for (const username of users) {
        await throttle();

        try {
          await followUserRespectingRestrictions({ username, skipPrivate });
        } catch (err) {
          logger.error(`Failed to follow user ${username}, continuing`, err);
          await this.pageService.takeScreenshot();
          await sleep(20000);
        }
      }
    };

    // https://github.com/mifi/SimpleInstaBot/issues/118#issuecomment-1067883091
    await this.pageService.page.setExtraHTTPHeaders({
      "Accept-Language": "en",
    });

    if (randomizeUserAgent) {
      const userAgentGenerated = new UserAgent({ deviceCategory: "desktop" });
      await this.pageService.page.setUserAgent(userAgentGenerated.toString());
    }
    if (userAgent) await this.pageService.page.setUserAgent(userAgent);

    if (enableCookies) await this.cookieService.tryLoadCookies();

    // https://github.com/mifi/SimpleInstaBot/issues/28
    const setLang = async (
      short: string,
      long: string,
      assumeLoggedIn = false
    ) => {
      logger.log(`Setting language to ${long} (${short})`);

      try {
        await sleep(1000);

        // when logged in, we need to go to account in order to be able to check/set language
        // (need to see the footer)
        if (assumeLoggedIn) {
          await this.pageService.gotoUrl(
            `${INSTAGRAM_URL}/language/preferences`
          );
        } else {
          await this.pageService.goHome();
        }

        await sleep(3000);
        await this.pageService.tryAcceptCookies();

        const elementHandle = await this.pageService.page.$(
          `select option::-p-text(${escapeXpathStr(long)})[value='${short}']`
        );
        if (!elementHandle) {
          throw new Error("Language selector not found");
        }
        logger.log("Found language selector");

        // https://stackoverflow.com/questions/45864516/how-to-select-an-option-from-dropdown-select
        const alreadyEnglish = await this.pageService.page.evaluate(
          (selectElem, short2) => {
            if (selectElem.selected) return true; // already selected?
            selectElem.selected = true;
            // eslint-disable-next-line no-undef
            const event = new Event("change", { bubbles: true });
            selectElem.dispatchEvent(event);
            return false;
          },
          elementHandle,
          short
        );

        if (alreadyEnglish) {
          logger.log("Already English language");
          if (!assumeLoggedIn) {
            await this.pageService.goHome(); // because we were on the settings page
            await sleep(1000);
          }
          return;
        }

        logger.log("Selected language");
        await sleep(3000);
        await this.pageService.goHome();
        await sleep(1000);
      } catch (err) {
        logger.error("Failed to set language, trying fallback (cookie)", err);
        // This doesn't seem to always work, hence why it's just a fallback now
        await this.pageService.takeScreenshot();
        await this.pageService.goHome();
        await sleep(1000);

        await this.pageService.browser.setCookie({
          name: "ig_lang",
          value: "en",
          domain: "www.instagram.com",
          path: "/",
          expires: -1,
          size: 9,
          httpOnly: false,
          secure: true,
          session: true,
          priority: "Medium",
          sameParty: false,
          sourceScheme: "Secure",
        });
        await sleep(1000);
        await this.pageService.goHome();
        await sleep(3000);
      }
    };

    const setEnglishLang = async (assumeLoggedIn: boolean) =>
      await setLang("en", "English", assumeLoggedIn);

    await setEnglishLang(false);

    if (!(await this.pageService.isLoggedIn())) {
      if (!myUsername || !password) {
        await this.cookieService.tryDeleteCookies();
        throw new Error(
          "No longer logged in. Deleting cookies and aborting. Need to provide username/password"
        );
      }

      try {
        await this.pageService.page.click(
          'a[href="/accounts/login/?source=auth_switcher"]'
        );
        await sleep(1000);
      } catch (err) {
        logger.info("No login page button, assuming we are on login form");
      }

      // Mobile version https://github.com/mifi/SimpleInstaBot/issues/7
      await this.pageService.tryPressButton(
        await this.pageService.page.$(
          `button::-p-text(${escapeXpathStr("Log In")})`
        ),
        "Login form button"
      );

      await this.pageService.page.type('input[name="username"]', myUsername, {
        delay: 50,
      });
      await sleep(1000);
      await this.pageService.page.type('input[name="password"]', password, {
        delay: 50,
      });
      await sleep(1000);

      for (;;) {
        const didClickLogin = await this.pageService.tryClickLogin();
        await this.pageService.takeScreenshot();
        if (didClickLogin) break;
        logger.warn(
          "Login button not found. Maybe you can help me click it? And also report an issue on github with a screenshot of what you're seeing :)"
        );
        await sleep(6000);
      }

      await sleepFixed(10000);

      // Sometimes login button gets stuck with a spinner
      // https://github.com/mifi/SimpleInstaBot/issues/25
      if (!(await this.pageService.isLoggedIn())) {
        logger.log("Still not logged in, trying to reload loading page");
        await this.pageService.page.reload();
        await sleep(5000);
      }

      let warnedAboutLoginFail = false;
      while (!(await this.pageService.isLoggedIn())) {
        if (!warnedAboutLoginFail)
          logger.warn(
            'WARNING: Login has not succeeded. This could be because of an incorrect username/password, or a "suspicious login attempt"-message. You need to manually complete the process, or if really logged in, click the Instagram logo in the top left to go to the Home page.'
          );
        warnedAboutLoginFail = true;
        await this.pageService.takeScreenshot();
        await sleep(5000);
      }

      // In case language gets reset after logging in
      // https://github.com/mifi/SimpleInstaBot/issues/118
      await setEnglishLang(true);

      // Mobile version https://github.com/mifi/SimpleInstaBot/issues/7
      await this.pageService.tryPressButton(
        await this.pageService.page.$(
          `button::-p-text(${escapeXpathStr("Save Info")})`
        ),
        "Login info dialog: Save Info"
      );
      // May sometimes be "Save info" too? https://github.com/mifi/instauto/pull/70
      await this.pageService.tryPressButton(
        await this.pageService.page.$(
          `button::-p-text(${escapeXpathStr("Save info")})`
        ),
        "Login info dialog: Save info"
      );
    }

    await this.pageService.tryPressButton(
      await this.pageService.page.$(
        `button::-p-text(${escapeXpathStr("Not Now")})`
      ),
      "Turn on Notifications dialog"
    );

    await this.cookieService.trySaveCookies();

    logger.log(
      `Have followed/unfollowed ${await this.db.getNumFollowedUsersThisTimeUnit(
        hourMs
      )} in the last hour`
    );
    logger.log(
      `Have followed/unfollowed ${await this.db.getNumFollowedUsersThisTimeUnit(
        dayMs
      )} in the last 24 hours`
    );
    logger.log(
      `Have liked ${await this.db.getNumLikesThisTimeUnit(
        dayMs
      )} images in the last 24 hours`
    );

    try {
      // eslint-disable-next-line no-underscore-dangle
      const detectedUsername = await this.pageService.page.evaluate(
        () => window._sharedData.config.viewer.username
      );
      if (detectedUsername) myUsername = detectedUsername;
    } catch (err) {
      logger.error("Failed to detect username", err);
    }

    if (!myUsername) {
      throw new Error("Don't know what's my username");
    }

    const { id: myUserId } = await navigateToUserAndGetData(myUsername);

    // --- END OF INITIALIZATION

    const doesUserFollowMe = async (username: string) => {
      try {
        logger.info("Checking if user", username, "follows us");
        const { id: userId } = await navigateToUserAndGetData(username);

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
        if (users.length < 2)
          throw new Error("Unable to find user follows list");
        // console.log(users, myUserId);
        return users.some(
          (user) =>
            String(user.pk) === String(myUserId) || user.username === myUsername
        ); // If they follow us, we will show at the top of the list
      } catch (err) {
        logger.error("Failed to check if user follows us", err);
        return undefined;
      }
    };

    async function unfollowNonMutualFollowers({ limit } = {}) {
      logger.log(`Unfollowing non-mutual followers (limit ${limit})...`);

      /* const allFollowers = await getFollowersOrFollowing({
      userId: myUserId,
      getFollowers: true,
    }); */
      const allFollowingGenerator = getFollowersOrFollowingGenerator({
        userId: myUserId,
        getFollowers: false,
      });

      async function condition(username: string) {
        // if (allFollowers.includes(u)) return false; // Follows us
        if (excludeUsers.includes(username)) return false; // User is excluded by exclude list
        if (await haveRecentlyFollowedUser(username)) {
          logger.log(`Have recently followed user ${username}, skipping`);
          return false;
        }

        const followsMe = await doesUserFollowMe(username);
        logger.info("User follows us?", followsMe);
        return followsMe === false;
      }

      return safelyUnfollowUserList(allFollowingGenerator, limit, condition);
    }

    const unfollowAllUnknown = async ({ limit } = {}) => {
      logger.log("Unfollowing all except excludes and auto followed");

      const unfollowUsersGenerator = getFollowersOrFollowingGenerator({
        userId: myUserId,
        getFollowers: false,
      });

      const condition = async (username: string) => {
        if (await this.db.getPrevFollowedUser(username)) return false; // we followed this user, so it's not unknown
        if (excludeUsers.includes(username)) return false; // User is excluded by exclude list
        return true;
      };

      return safelyUnfollowUserList(unfollowUsersGenerator, limit, condition);
    };

    const unfollowOldFollowed = async ({ ageInDays, limit } = {}) => {
      assert(ageInDays);

      logger.log(
        `Unfollowing currently followed users who were auto-followed more than ${ageInDays} days ago (limit ${limit})...`
      );

      const followingUsersGenerator = getFollowersOrFollowingGenerator({
        userId: myUserId,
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

      return await safelyUnfollowUserList(
        followingUsersGenerator,
        limit,
        condition
      );
    };

    const listManuallyFollowedUsers = async () => {
      const allFollowing = await getFollowersOrFollowing({
        userId: myUserId,
        getFollowers: false,
      });

      const followedUsers = await this.db.getPrevFollowedUsers();
      return allFollowing.filter(
        (u) => !followedUsers.find(u) && !excludeUsers.includes(u)
      );
    };

    return {
      unfollowNonMutualFollowers,
      unfollowAllUnknown,
      unfollowOldFollowed,
      followUser,
      unfollowUser,
      likeUserImages,
      listManuallyFollowedUsers,
      getFollowersOrFollowing,
      getUsersWhoLikedContent,
      safelyUnfollowUserList,
      safelyFollowUserList,
      followUsersFollowers: processUsersFollowers,
      doesUserFollowMe,
      navigateToUserAndGetData,
      dailyFollowedUsers: () => dailyFollowedUsers,
      dailyUnfollowedUsers: () => dailyUnfollowedUsers,
      dailyLikedPhotos: () => dailyLikedPhotos,
    };
  }
}
