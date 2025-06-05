import { ElementHandle, Page } from "puppeteer";
import {
  escapeXpathStr,
  getUserPageUrl,
  logger,
  sleep,
  sleepFixed,
} from "../utils.ts";
import { join } from "@std/path/join";
import {
  INSTAGRAM_URL,
  MAX_ERRORS,
  REQUEST_EXCEED_MESSAGE,
  REQUEST_EXCEED_SLEEP_TIME,
} from "../const/const.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { inject, injectable } from "inversify";
import { Browser } from "./browser.ts";
import { Browser as PuppetterBrowser } from "puppeteer";
import {
  FollowedUser,
  InboxNotificationResponse,
  PageJson,
  UnfollowedUser,
  UserData,
  UserNotification,
} from "../types.ts";
import { TYPES } from "../symbols.ts";
import { Database } from "./db.ts";
import { ChecksService } from "./checksService.ts";
import { OptionsRepository } from "./optionsRepository.ts";
import { createCursor, GhostCursor } from "ghost-cursor";
import { AIService } from "./aiService.ts";

@injectable()
export class PageService {
  @inject(TYPES.Database)
  db: Database;
  @inject(TYPES.ChecksService)
  checksService: ChecksService;
  @inject(TYPES.OptionsRepository)
  optionsRepository: OptionsRepository;
  @inject(TYPES.AIService)
  aiService: AIService;

  private screenshotsPath: string;
  page: Page;
  browser: PuppetterBrowser;
  username: string;
  userDataCache: Record<string, UserData> = {};
  cursor: GhostCursor;

  async initPageService(username: string) {
    let userAgent = await this.db.getSavedUserAgent();
    if (!userAgent) {
      userAgent = this.db.generateUserAgent();
      await this.db.saveUserAgent(userAgent);
    }

    this.browser = await new Browser().init(userAgent);
    this.page = await this.browser.newPage();
    this.cursor = createCursor(this.page);
    this.username = username;
    this.userDataCache = {};
    this.screenshotsPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "screenshots",
      this.username,
    );

    return this;
  }

  async checkActionBlocked() {
    if (await this.isActionBlocked()) {
      throw new Error("Aborted session due to action blocked");
    }
  }

  async takeScreenshot() {
    if (!Deno.env.get("TAKE_SCREENSHOTS")) return;
    try {
      fs.ensureDirSync(this.screenshotsPath);
      const fileName = `${new Date().toUTCString()}.jpg`;
      logger.log("Taking screenshot", fileName);
      await this.page.screenshot({
        path: join(this.screenshotsPath, fileName),
        type: "jpeg",
        quality: 30,
      });
      return fileName;
    } catch (err) {
      logger.error("Failed to take a screenshot", err);
    }
  }

  async isLoggedIn() {
    return !!(await this.page.$('[aria-label="Home"]'));
  }

  // How to test xpaths in the browser:
  // document.evaluate("your xpath", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null ).singleNodeValue
  async findButtonWithText(text: string) {
    // todo escape text?

    // button seems to look like this now:
    // <button class="..."><div class="...">Follow</div></button>
    // https://sqa.stackexchange.com/questions/36918/xpath-text-buy-now-is-working-but-not-containstext-buy-now
    // https://github.com/mifi/SimpleInstaBot/issues/106
    const elementHandles = await this.page.$(
      `header ::-p-xpath(//*[text()=${escapeXpathStr(text)}])`,
    );
    return elementHandles ?? undefined;
  }

  async isActionBlocked() {
    if (await this.page.$(`*::-p-text(${escapeXpathStr("Action Blocked")})`)) {
      return true;
    }
    if (await this.page.$(`*::-p-text(${escapeXpathStr("Try Again Later")})`)) {
      return true;
    }
    return false;
  }

  isAlreadyOnUserPage(username: string) {
    const url = getUserPageUrl(username);
    // optimization: already on URL? (ignore trailing slash)
    return this.page.url().replace(/\/$/, "") === url.replace(/\/$/, "");
  }

  // See https://github.com/mifi/SimpleInstaBot/issues/140#issuecomment-1149105387
  async gotoUrl(url: string) {
    return await this.page.goto(url, {
      waitUntil: ["load", "domcontentloaded", "networkidle2"],
    });
  }

  async homeLogoHandler() {
    const handler = await this.page.$('a[href="/"]');
    if (handler) {
      return handler;
    } else return await this.page.$('a[href="/?hl=en"]');
  }

  async goHome() {
    await this.tryPressButton(await this.homeLogoHandler(), "Home logo");
    if (
      this.page.url() === `${INSTAGRAM_URL}/` ||
      this.page.url() === `${INSTAGRAM_URL}/?hl=en`
    ) {
      return;
    }

    logger.warn("Failed to go home, retrying using url...");
    return await this.gotoUrl(`${INSTAGRAM_URL}/?hl=en`);
  }

  async getPageJson(): Promise<PageJson> {
    const pre = await this.page.$("pre");
    if (!pre) {
      logger.error("No pre element found");
      throw new Error("No pre element found");
    }
    return JSON.parse(await (await pre.getProperty("textContent")).jsonValue());
  }

  // Tries to accept cookies by clicking through a few possible dialogs
  async tryAcceptCookies(): Promise<void> {
    await this.tryPressButton(
      await this.page.$(`button::-p-text(${escapeXpathStr("Accept")})`),
      "Accept cookies dialog",
    );
    await this.tryPressButton(
      await this.page.$(`::-p-text(${escapeXpathStr("Allow all cookies")})`),
      "Accept cookies dialog 2 button 1",
      10000,
    );
    await this.tryPressButton(
      await this.page.$(
        `::-p-text(${escapeXpathStr("Allow essential and optional cookies")})`,
      ),
      "Accept cookies dialog 2 button 2",
      10000,
    );
  }

  async tryPressButton(
    elementHandle: ElementHandle | null,
    name: string,
    sleepMs = 3000,
  ) {
    if (!elementHandle) {
      logger.warn(`Button not found: ${name}`);

      return false;
    }
    logger.log(`Pressing button: ${name}`);

    try {
      await this.cursor.click(elementHandle);
      await sleep(sleepMs);

      return true;
    } catch (err) {
      logger.warn(err);
      logger.warn(`Failed to ghost press button: ${name}`);
    }
    try {
      await elementHandle.click();
      await sleep(sleepMs);
      return true;
    } catch (err) {
      logger.warn(err);
      logger.warn(`Failed to click button: ${name}`);
      return false;
    }
  }

  /**
   * Process stories of a follower, liking a specified number of stories based on a like ratio.
   * @param params.likeRatio - The ratio of stories to like (default is 0.4).
   */
  async processStories({
    follower,
    likeRatio = 0.4,
  }: {
    follower: string;
    likeRatio?: number;
  }) {
    const { storyLikePerUser, maxStoryLikePerDay } = this.optionsRepository
      .getOptions();
    let storiesViewed = 0;
    let followerStoriesLikedToday = 0;

    const hasStory = await this.clickStoryIfHas(follower);
    if (!hasStory) return;

    const likedStoriesToday = await this.db.getLikedStoriesToday();

    likedStoriesToday.forEach((story) => {
      if (story.username === follower) {
        followerStoriesLikedToday++;
      }
    });
    if (followerStoriesLikedToday >= storyLikePerUser) {
      logger.log(
        `Already liked ${followerStoriesLikedToday} stories for ${follower} today, stopping liking stories`,
      );
      return;
    }

    let likedStoriesTodayCount = likedStoriesToday.length;

    while (storiesViewed < 5) {
      if (followerStoriesLikedToday >= storyLikePerUser) {
        logger.log(
          `Already liked enough stories for the user ${follower}, breaking`,
        );
        break;
      }
      if (likedStoriesTodayCount >= maxStoryLikePerDay) {
        logger.log(
          `Already liked ${likedStoriesTodayCount} stories today, stopping liking stories`,
        );
        break;
      }
      await this.pauseStory();

      // Randomly like stories based on likeRatio
      if (Math.random() < likeRatio) {
        if (likedStoriesTodayCount >= maxStoryLikePerDay) {
          logger.log(
            `Already liked ${likedStoriesTodayCount} stories today, stopping liking stories`,
          );
          break;
        }
        const liked = await this.tryPressLikeButton();
        if (liked) {
          this.db.addLikedStory({
            username: follower,
            time: new Date().getTime(),
          });
          likedStoriesTodayCount++;
          followerStoriesLikedToday++;
        }
      }
      // Skip story
      const clicked = await this.clickIgButton({
        selector: 'svg[aria-label="Next"]',
        buttonDescription: "Next story button",
      });
      if (!clicked) {
        logger.log("No more stories, breaking");
        break;
      }
      storiesViewed++;
    }
    const closeClicked = await this.tryPressCloseButton();

    if (!closeClicked) {
      logger.warn("Failed to close story");
    }
  }

  async findFollowButton() {
    let button = await this.findButtonWithText("Follow");
    if (button) return button;

    button = await this.findButtonWithText("Follow Back");
    if (button) return button;

    return undefined;
  }

  async findUnfollowButton() {
    let button = await this.findButtonWithText("Following");
    if (button) return button;

    button = await this.findButtonWithText("Requested");
    if (button) return button;

    let elementHandles = await this.page.$(
      "header button span[aria-label='Following']",
    );
    if (elementHandles) return elementHandles;

    elementHandles = await this.page.$(
      "header button span[aria-label='Requested']",
    );
    if (elementHandles) return elementHandles;

    elementHandles = await this.page.$(
      "header button svg[aria-label='Following']",
    );
    if (elementHandles) return elementHandles;

    elementHandles = await this.page.$(
      "header button svg[aria-label='Requested']",
    );
    if (elementHandles) return elementHandles;

    return undefined;
  }

  async tryPressLikeButton(wrapper: ElementHandle | Page = this.page) {
    const likeButton = await this.getIgButton({
      wrapper,
      selector: 'svg[aria-label="Like"]',
      buttonDescription: "Like button",
    });

    if (likeButton) {
      logger.log("Like button found");
      await this.tryPressButton(likeButton, "Like button");
      const didButtonChangeState = !!(await likeButton.$(
        'svg[aria-label="Unlike"]',
      ));
      logger.warn("Did button change state?", didButtonChangeState);
      await sleep(2000);
      return didButtonChangeState;
    }
    logger.log("Like button not found");
    return false;
  }

  async tryPressCloseButton(wrapper: ElementHandle | Page = this.page) {
    const smallClose = await this.clickIgButton({
      wrapper,
      selector: 'svg[aria-label="Close"][height="18"]',
      buttonDescription: "Close button",
    });

    if (smallClose) return true;

    logger.log("Small close (18px) button not found. Trying 24px");

    return await this.clickIgButton({
      wrapper,
      selector: 'svg[aria-label="Close"][height="24"]',
      buttonDescription: "Close button",
    });
  }

  async clickStoryIfHas(username: string) {
    if (username && !this.isAlreadyOnUserPage(username)) {
      await this.gotoUrl(`${INSTAGRAM_URL}/${username}`);
    }

    const profilePicture = await this.getIgButton({
      selector: 'img[alt*="profile picture"]',
      buttonDescription: "Story profile picture",
    });

    const hasStory = await profilePicture?.$("canvas");

    if (hasStory) {
      logger.log("User has story, clicking");
      await this.tryPressButton(profilePicture, "Story profile picture", 1000);
      return true;
    }
    logger.log("User does not have story");
    return false;
  }

  async pauseStory() {
    const likeButton = await this.getIgButton({
      selector: 'svg[aria-label="Pause"]',
      buttonDescription: "Pause button",
    });

    if (likeButton) {
      logger.log("Pause button found");
      await this.tryPressButton(likeButton, "Pause button", 1000);
      const didButtonChangeState = !!(await likeButton.$(
        'svg[aria-label="Play"]',
      ));
      logger.warn("Did button change state?", didButtonChangeState);

      await sleep(2000);
      return didButtonChangeState;
    }
    logger.log("Pause button not found");
    return false;
  }

  async findUnfollowConfirmButton() {
    let elementHandles = await this.page.$(
      `div[role="dialog"] div::-p-text(${escapeXpathStr("Unfollow")})`,
    );
    if (elementHandles) return elementHandles;

    // https://github.com/mifi/SimpleInstaBot/issues/191
    elementHandles = await this.page.$(
      `div[role="dialog"] div[role="button"]::-p-text(${
        escapeXpathStr(
          "Unfollow",
        )
      })`,
    );
    return elementHandles;
  }

  async tryClickLogin() {
    const tryClickButton = async (xpath: string) => {
      const btn = await this.page.$(xpath);
      if (!btn) return false;
      await btn.click();
      return true;
    };

    if (await tryClickButton(`button::-p-text(${escapeXpathStr("Log In")})`)) {
      return true;
    }
    if (await tryClickButton(`button::-p-text(${escapeXpathStr("Log in")})`)) {
      return true;
    }
    if (await tryClickButton(`div::-p-text(${escapeXpathStr("Log in")})`)) {
      return true;
    }
    if (await tryClickButton(`div::-p-text(${escapeXpathStr("Log in")})`)) {
      return true;
    }
    // https://github.com/mifi/instauto/pull/110 https://github.com/mifi/instauto/issues/109
    return false;
  }

  async navigateToUserAndGetData(username: string) {
    const cachedUserData = this.userDataCache[username];

    if (this.isAlreadyOnUserPage(username)) {
      // assume we have data
      return cachedUserData;
    }

    const doesUserExist = await this.goToUser(username);
    if (!doesUserExist) {
      return undefined;
    }

    if (cachedUserData != null) {
      // if we already have userData, just navigate
      return cachedUserData;
    }

    const getUserDataFromPage = async () => {
      // https://github.com/mifi/instauto/issues/115#issuecomment-1199335650
      // to test in browser: document.getElementsByTagName('html')[0].innerHTML.split('\n');
      try {
        const body = await this.page.content();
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
            return q.data.user as UserData;
          }
        }
      } catch (err) {
        logger.warn(
          `Unable to get user data from page (${err?.name}) - This is normal`,
        );
        // @ts-ignore
        if (err.message?.includes(REQUEST_EXCEED_MESSAGE)) {
          logger.log(`Possibility of too many requests`);
          await sleep(REQUEST_EXCEED_SLEEP_TIME);
        }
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
          await this.page.evaluate(async (username2) => {
            const response = await window.fetch(
              `https://i.instagram.com/api/v1/users/web_profile_info/?username=${
                encodeURIComponent(
                  username2.toLowerCase(),
                )
              }`,
              {
                mode: "cors",
                credentials: "include",
                headers: { "x-ig-app-id": "936619743392459" },
              },
            );
            await response.json(); // else it will not finish the request
          }, username);
          // todo `https://i.instagram.com/api/v1/users/${userId}/info/`
          // https://www.javafixing.com/2022/07/fixed-can-get-instagram-profile-picture.html?m=1
        } catch (err) {
          // @ts-ignore
          if (err.message?.includes(REQUEST_EXCEED_MESSAGE)) {
            logger.log(`Possibility of too many requests`);
            await sleep(REQUEST_EXCEED_SLEEP_TIME);
          }
          logger.error("Failed to manually send request", err);
        }
      }, 5000);

      try {
        const [foundResponse] = await Promise.all([
          this.page.waitForResponse(
            (response) => {
              const request = response.request();
              return (
                request.method() === "GET" &&
                new RegExp(
                  `https:\\/\\/i\\.instagram\\.com\\/api\\/v1\\/users\\/web_profile_info\\/\\?username=${
                    encodeURIComponent(
                      username.toLowerCase(),
                    )
                  }`,
                ).test(request.url())
              );
            },
            { timeout: 30000 },
          ),
          this.goToUser(username),
        ]);

        const json = JSON.parse(await foundResponse.text());
        return json.data.user as UserData;
      } catch (err) {
        logger.warn(
          err,
          `Unable to get user data from intercepted request - This is normal`,
        );
        // @ts-ignore
        if (err?.message?.includes(REQUEST_EXCEED_MESSAGE)) {
          logger.log(`Possibility of too many requests`);
          await sleep(REQUEST_EXCEED_SLEEP_TIME);
        }
      } finally {
        clearTimeout(t);
      }
    };

    logger.log("Trying to get user data from HTML");

    let userData = await getUserDataFromPage();
    if (userData) {
      this.userDataCache[username] = userData;
      return userData;
    }

    logger.log("Need to intercept network request to get user data");

    // works for old accounts only:
    userData = await getUserDataFromInterceptedRequest();
    if (userData) {
      this.userDataCache[username] = userData;
      return userData;
    }

    return undefined;
  }

  async followUser(username: string) {
    const doesUserExist = await this.goToUser(username);
    if (!doesUserExist) {
      return false;
    }
    const elementHandle = await this.findFollowButton();

    if (!elementHandle) {
      if (await this.findUnfollowButton()) {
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

      await this.checkActionBlocked();

      const elementHandle2 = await this.findUnfollowButton();

      // Don't want to retry this user over and over in case there is an issue https://github.com/mifi/instauto/issues/33#issuecomment-723217177
      const entry: FollowedUser = {
        username,
        time: new Date().getTime(),
        failed: elementHandle2 ? 0 : 1,
      };

      await this.db.addPrevFollowedUser(entry);

      if (!elementHandle2) {
        logger.log("Button did not change state - Sleeping 1 min");
        await this.takeScreenshot();
        await sleep(60000);
        throw new Error("Button did not change state");
      }
    }

    await sleep(1000);
    return true;
  }

  // See https://github.com/timgrossmann/InstaPy/pull/2345
  // https://github.com/timgrossmann/InstaPy/issues/2355
  async unfollowUser(username: string) {
    const doesUserExist = await this.goToUser(username);
    if (!doesUserExist) {
      return false;
    }
    logger.log(`Unfollowing user ${username}`);

    const res: UnfollowedUser = {
      username,
      time: new Date().getTime(),
      no_action_taken: 0,
    };

    const elementHandle = await this.findUnfollowButton();
    if (!elementHandle) {
      const elementHandle2 = await this.findFollowButton();
      if (elementHandle2) {
        logger.log("User has been unfollowed already");
        res.no_action_taken = 1;
      } else {
        logger.log("Failed to find unfollow button");
        res.no_action_taken = 1;
      }
    }

    if (elementHandle) {
      await this.tryPressButton(elementHandle, "Unfollow button");
      await sleep(1000);
      const confirmHandle = await this.findUnfollowConfirmButton();
      if (confirmHandle) {
        await this.tryPressButton(confirmHandle, "Confirm unfollow button");
      }

      await sleep(5000);

      await this.checkActionBlocked();

      const elementHandle2 = await this.findFollowButton();
      if (!elementHandle2) {
        throw new Error("Unfollow button did not change state");
      }
    }

    await this.db.addPrevUnfollowedUser(res);

    await sleep(1000);

    return res;
  }

  safelyUnfollowUserList = async (
    usersToUnfollow: FollowedUser[],
    limit: number,
    condition: (username: string) => Promise<boolean>,
  ) => {
    logger.log("Unfollowing users, up to limit", limit);

    let errorCount = 0;
    let peopleProcessed = 0; // Number of people processed
    let peopleUnfollowed = 0; // Number of people actually unfollowed (button pressed)

    for (const user of usersToUnfollow) {
      if (await condition(user.username)) {
        try {
          const userFound = await this.goToUser(user.username);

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
          errorCount++;
          logger.error("Failed to unfollow, continuing with next", err);
          if (errorCount >= MAX_ERRORS) {
            logger.error("Too many errors, stopping");
            return;
          }
        }
      }
    }

    logger.log("Done with unfollowing", peopleProcessed, peopleUnfollowed);

    return peopleUnfollowed;
  };

  async shouldFollowUser(username: string) {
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

    await this.goToUser(username);

    if (
      skipPrivate &&
      (await this.page.$(`::-p-text(${escapeXpathStr("account is private")})`))
    ) {
      logger.log("User is private, skipping");
      await this.db.saveUsername(username, true);
      return false;
    }

    const graphqlUser = await this.navigateToUserAndGetData(username);

    if (!graphqlUser) {
      logger.error("Failed to get user data.", username);
      return false;
    }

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
    } = graphqlUser;

    const ratio = followedByCount / (followsCount || 1);

    if (isPrivate && skipPrivate) {
      logger.log("User is private, skipping");
      await this.db.saveUsername(username, true);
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
      (followUserMaxPosts != null && postsCount > followUserMaxPosts) ||
      (followUserMinPosts != null && postsCount < followUserMinPosts)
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

    const screenshotPath = await this.takeScreenshot();

    // In case of screenshot error or SKIP_AI flag is set, return true
    if (!screenshotPath || Deno.env.get("SKIP_AI")) {
      return true;
    }

    try {
      return await this.aiService.shouldFollowUser(
        username,
        join(
          this.screenshotsPath, // Folder path
          screenshotPath,
        ),
      );
    } catch (err) {
      logger.error("AI service failed, returning true", err);
      return true;
    }
  }

  async followUserRespectingRestrictions(username: string) {
    if (await this.db.getPrevFollowedUser(username)) {
      logger.log("Skipping already followed user", username);
      return false;
    }

    const graphqlUser = await this.navigateToUserAndGetData(username);

    if (!graphqlUser) {
      logger.error("Failed to get user data, skipping", username);
      return false;
    }

    const shouldFollowUser = await this.shouldFollowUser(username);

    if (!shouldFollowUser) {
      return false;
    }

    const followed = await this.followUser(username);

    await sleep(30000);
    await this.checksService.throttle();

    return followed;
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
        await this.takeScreenshot();
        await sleep(20000);
      }
    }
  };

  async tryLogin() {
    await this.tryAcceptCookies();

    if (!(await this.isLoggedIn())) {
      const { username, password } = this.optionsRepository.getOptions();
      if (!username || !password) {
        throw new Error("No username or password provided");
      }
      try {
        await this.page.click(
          'a[href="/accounts/login/?source=auth_switcher"]',
        );
        await sleep(1000);
      } catch (err) {
        logger.info("No login page button, assuming we are on login form");
      }

      // Mobile version https://github.com/mifi/SimpleInstaBot/issues/7
      await this.tryPressButton(
        await this.page.$(`button::-p-text(${escapeXpathStr("Log In")})`),
        "Login form button",
      );

      await this.page.type('input[name="username"]', username, {
        delay: 50,
      });
      await sleep(1000);
      await this.page.type('input[name="password"]', password, {
        delay: 50,
      });
      await sleep(1000);

      const didClickLogin = await this.tryClickLogin();
      if (!didClickLogin) {
        logger.warn(
          "Login button not found. Maybe you can help me click it? And also report an issue on github with a screenshot of what you're seeing :)",
        );
        await this.takeScreenshot();
        await sleep(6000);
        throw new Error("Failed to click login");
      }

      if (
        await this.page.$(
          `div::-p-text(${
            escapeXpathStr(
              "Sorry, your password was incorrect. Please double-check your password.",
            )
          })`,
        )
      ) {
        throw new Error("Incorrect username or password");
      }

      await sleep(5000);
      // Check if two factor auth is required by looking for the possible messages
      const isTwoFactorAuth = !!(await this.page
        .url()
        .includes("login/two_factor"));

      if (isTwoFactorAuth) {
        logger.warn(
          "Two factor authentication required. Please enter the code manualy...",
        );
        await sleep(120000);

        await this.tryPressButton(
          await this.page.$(`button::-p-text(${escapeXpathStr("Confirm")})`),
          "Confirm button",
        );
        await sleep(5000);

        if (
          await this.page.$(
            `p::-p-text(${
              escapeXpathStr(
                "Please check the security code and try again.",
              )
            })`,
          )
        ) {
          throw new Error(
            "Two factor authentication failed, the code was not accepted",
          );
        } else if (
          await this.page.$(
            `p::-p-text(${escapeXpathStr("A security code is required.")})`,
          )
        ) {
          throw new Error(
            "Two factor authentication failed, the code was not entered",
          );
        }
      }

      await sleepFixed(10000);

      // Sometimes login button gets stuck with a spinner
      // https://github.com/mifi/SimpleInstaBot/issues/25
      if (!(await this.isLoggedIn())) {
        logger.log("Still not logged in, trying to reload loading page");
        await this.page.reload();
        await sleep(5000);
      }

      let warnedAboutLoginFail = false;
      while (!(await this.isLoggedIn())) {
        if (!warnedAboutLoginFail) {
          logger.warn(
            'WARNING: Login has not succeeded. This could be because of an incorrect username/password, or a "suspicious login attempt"-message. You need to manually complete the process, or if really logged in, click the Instagram logo in the top left to go to the Home page.',
          );
        }
        warnedAboutLoginFail = true;
        await this.takeScreenshot();
        await sleep(5000);
      }
    }
  }

  async trySaveLoginInfo() {
    // Mobile version https://github.com/mifi/SimpleInstaBot/issues/7
    await this.tryPressButton(
      await this.page.$(`button::-p-text(${escapeXpathStr("Save Info")})`),
      "Login info dialog: Save Info",
    );
    // May sometimes be "Save info" too? https://github.com/mifi/instauto/pull/70
    await this.tryPressButton(
      await this.page.$(`button::-p-text(${escapeXpathStr("Save info")})`),
      "Login info dialog: Save info",
    );
  }

  async tryTurnOffNotifications() {
    const notNowButton = await this.page.waitForSelector(
      `button::-p-text(${escapeXpathStr("Not Now")})`,
    );
    await this.tryPressButton(notNowButton, "Not now");
    logger.log("Turned off notifications");
  }

  async goToClientUserPage() {
    const { username } = this.optionsRepository.getOptions();

    try {
      const userLink = await this.page.waitForSelector(
        `a[role="link"][href="/${username}/"]`,
      );
      if (userLink) {
        await this.tryPressButton(userLink, "Client user link");
      }
    } catch (err) {
      logger.error(
        `User ${username} does not exist, skipping and going to the next one`,
      );
      return false;
    }

    if (this.page.url().includes(`${INSTAGRAM_URL}/${username}`)) {
      logger.log("Successfully navigated to", username);
    } else {
      logger.log("Could not navigate to", username, "retrying using url");
      await this.page.goto(`https://www.instagram.com/${username}/`);
    }

    return this.page.url().includes(`${INSTAGRAM_URL}/${username}`);
  }

  async goToUser(username: string) {
    if (this.isAlreadyOnUserPage(username)) return true;

    const isMyUsername =
      username === this.optionsRepository.getOptions().username;

    if (isMyUsername) {
      return await this.goToClientUserPage();
    }

    try {
      const searchClicked = await this.clickIgButton({
        selector: 'svg[aria-label="Search"]',
        buttonDescription: "Search button",
        isLink: true,
      });

      if (!searchClicked) {
        throw new Error("Search button not found. Retrying using url.");
      }

      await sleep(3000);

      // Wait for the search input to appear and type the username
      const searchInput = await this.page.waitForSelector(
        'input[aria-label="Search input"]',
      );
      if (!searchInput) {
        logger.error("Search input not found. Retrying using url.");
        return await this.page.goto(`https://www.instagram.com/${username}/`);
      }
      await searchInput.type(username, { delay: 100 });

      await sleep(3000);

      await this.clickIgButton({
        selector: `a[role="link"][href="/${username}/"]`,
        buttonDescription: "User link",
        isLink: true,
      });

      if (this.page.url().includes(`${INSTAGRAM_URL}/${username}`)) {
        logger.log("Successfully navigated to", username);
        return true;
      }

      throw new Error("Could not navigate to user using search");
    } catch (err) {
      logger.log(
        "Could not navigate to",
        `${username}.`,
        "Retrying using url...",
      );
      await this.gotoUrl(`https://www.instagram.com/${username}/`);
    }

    const doesUserExist = await this.page.$(`span::-p-text(${username})`);
    if (!doesUserExist) {
      logger.error(
        `User ${username} does not exist, skipping and going to the next one`,
      );
      return false;
    }

    await sleep(3000);

    return this.page.url().includes(`${INSTAGRAM_URL}/${username}`);
  }

  /** A lot of buttons are created in a very specific way.
    They are divs with role="button" that contain an svg element.
    Therefore it's not possible to click only SVG element because sometimes it does not trigger events.
    This function finds the button that contains the svg element and clicks it.
  */
  async getIgButton({
    selector,
    wrapper = this.page,
    buttonDescription,
    isLink = false,
  }: {
    selector: string;
    wrapper?: ElementHandle | Page;
    buttonDescription: string;
    isLink?: boolean;
  }) {
    const potentialWrapperButtons = await wrapper.$$(
      isLink ? 'a[role="link"]' : 'div[role="button"]',
    );
    const svgButtons = await Promise.all(
      potentialWrapperButtons.map((el) => el.$(selector)),
    );
    const [button] = potentialWrapperButtons.filter((_el, index) => {
      return !!svgButtons[index];
    });
    if (!button) {
      logger.log(`${buttonDescription} not found`);
      return null;
    }

    return button;
  }

  /** A lot of buttons are created in a very specific way.
    They are divs with role="button" that contain an svg element.
    Therefore it's not possible to click only SVG element because sometimes it does not trigger events.
    This function finds the button that contains the svg element and clicks it.
  */
  async clickIgButton(options: {
    selector: string;
    wrapper?: ElementHandle | Page;
    buttonDescription: string;
    isLink?: boolean;
  }) {
    const button = await this.getIgButton(options);

    if (!button) {
      return false;
    }

    return this.tryPressButton(button, options.buttonDescription);
  }

  /**
   * Like posts on the Instagram homepage.
   */
  async likeHomePagePosts(
    numberOfPostsToLike: number,
    likeRatio = 0.4,
  ): Promise<void> {
    await this.goHome();
    await this.page.waitForSelector("article");

    let likedPosts = 0;
    let seenPosts = 0;

    wrapperLoop: while (likedPosts < numberOfPostsToLike) {
      const posts = await this.page.$$("article");

      // Start from posts that have not been seen yet
      for (let i = seenPosts; i < posts.length; i++) {
        if (likedPosts >= numberOfPostsToLike) break wrapperLoop;

        await this.page.evaluate((post) => {
          post.scrollIntoView({ behavior: "smooth" });
        }, posts[i]);

        await sleep(2000);

        // Randomly like posts based on the like ratio
        if (Math.random() <= likeRatio) {
          const isButtonLiked = await this.tryPressLikeButton(posts[i]);

          if (isButtonLiked) {
            likedPosts++;
            await sleep(2000);
          } else {
            logger.log("Liking post failed, breaking loop");
            break;
          }

          logger.log("Entering a post to get post information");

          const commentButtonClicked = await this.clickIgButton({
            selector: 'svg[aria-label="Comment"]',
            wrapper: posts[i],
            buttonDescription: "Comment button",
          });

          if (!commentButtonClicked) {
            logger.error("Comment button not clicked, continue to next post");
            continue;
          }

          const wrapper =
            (await this.page.waitForSelector("div[role='dialog']")) ??
              this.page;

          const usernameContainer = await wrapper.$(
            'div[role="presentation"] a',
          );

          const username = await this.page.evaluate(
            (el) => el.innerText,
            usernameContainer,
          );

          if (!username) {
            logger.error("Failed to get username, breaking loop");
            break wrapperLoop;
          }

          this.db.addLikedPhoto({
            username: username,
            time: new Date().getTime(),
            href: this.page.url(),
          });
          await sleep(2000);

          const closed = await this.tryPressCloseButton();
          if (!closed) {
            logger.error("Failed to close post, breaking loop");
            break wrapperLoop;
          }
        }

        logger.log("scrolling down to load more posts");

        await this.page.evaluate(() => {
          (window as any).scrollBy({
            left: 0,
            top: (window as any).innerHeight,
            behavior: "smooth",
          });
        });

        seenPosts++;
        await sleep(3000);
      }
    }
  }

  async openNotifications() {
    const notificationsClicked = await this.clickIgButton({
      selector: 'svg[aria-label="Notifications"]',
      buttonDescription: "Notifications button",
      isLink: true,
    });

    if (!notificationsClicked) {
      throw new Error("Could not click notifications.");
    }

    await sleep(3000);

    if (!(await this.areNotificationsOpen())) {
      throw new Error("Notifications not found.");
    }

    await sleep(3000);
  }

  async areNotificationsOpen() {
    return !!(await this.page.$(
      `div[aria-level="1"][role="heading"] ::-p-xpath(//*[text()=${
        escapeXpathStr(
          "Notifications",
        )
      }])`,
    ));
  }

  async saveNotificationEvents(events: UserNotification[]) {
    logger.log("Saving notification events");
    for (const event of events) {
      await this.db.saveEvent(event);
    }
  }

  async interceptNotifications() {
    let gotResponse = false;

    this.page.on("response", async (response) => {
      if (response.url().includes("news/inbox/")) {
        logger.log("Intercepted response", response.url());
        const notification: InboxNotificationResponse = await response.json();
        gotResponse = true;
        this.page.removeAllListeners("response");
        await this.saveNotificationEvents(
          notification.new_stories.concat(notification.old_stories),
        );
      }
    });

    if (!(await this.areNotificationsOpen())) {
      await this.openNotifications();
    }

    await sleep(3000);

    logger.log("Checking for notifications response...");

    if (!gotResponse) {
      throw new Error("Failed to intercept notifications");
    }
  }

  /**
   * Enters posts from users profile page.
   * @param numberOfPosts - Number of posts to enter.
   * @param callback - Callback function to execute after entering each post.
   * @example
   * await enterPostsFromProfile(3, () => {
   *    analyzeProfile();
   *    tryPressLikeButton();
   * });
   */
  async enterPostsFromProfile(
    numberOfPosts: number,
    callback: () => Promise<void>,
  ) {
    logger.log(
      `Entering ${numberOfPosts} posts from profile page and analyzing them`,
    );

    await this.page.waitForSelector("a[href*='/p/'],a[href*='/reel/']");

    // Select both posts and reels
    const posts = await this.page.$$(
      "a[role='link'][href*='/p/'],a[role='link'][href*='/reel/']",
    );

    logger.log(`Found ${posts.length} posts on profile page`);
    if (posts.length === 0) {
      logger.warn("No posts found on profile page");
      return;
    }

    const postsToEnter = posts.length > numberOfPosts
      ? posts.slice(0, numberOfPosts)
      : posts;

    // Use for...of loop instead of forEach to properly handle async operations
    for (let i = 0; i < postsToEnter.length; i++) {
      const post = postsToEnter[i];
      logger.log(`Processing post ${i + 1}`);

      await this.tryPressButton(post, `Post ${i + 1}`, 5000);
      await sleep(2000);

      // Execute the callback and wait for it to complete
      await callback();

      await this.tryPressCloseButton();
      await sleep(3000); // Add delay between posts
    }

    logger.log(`Finished processing ${postsToEnter.length} posts`);
  }

  /**
   * Analyzes a users post using AI.
   * Analysis is based on the caption, hashtags, and user bio.
   */
  async analyzePost() {
    logger.log("Analyzing post content with hashtags");

    try {
      // Get the post caption
      const descriptionContainer = await this.page.$("ul li h1");
      if (!descriptionContainer) {
        logger.warn("Description container not found");
        return;
      }

      const caption = await this.page.evaluate(
        (el) => el.textContent,
        descriptionContainer,
      );

      if (!caption) {
        logger.log("Caption not found, skipping post analysis");
        return;
      }

      // Extract hashtags from caption
      const captionHashtags = (caption.match(/#[\w]+/g) || []).map((tag) =>
        tag.substring(1)
      );
      logger.log(`Found ${captionHashtags.length} hashtags in post caption`);

      // Get username from post
      const usernameContainer = await this.page.$("header a");
      const username = await this.page.evaluate(
        (el) => el.textContent,
        usernameContainer,
      );

      if (!username) {
        logger.warn("Username not found, using current URL to determine");
        const currentUrl = this.page.url();
        const urlUsername = currentUrl.split("/")[3]; // Extract username from URL
        if (!urlUsername) {
          logger.error("Could not determine username");
          return;
        }
      }

      // Send data to AI service for analysis
      const analysis = await this.aiService.analyzePostContent({
        username,
        caption,
        hashtags: captionHashtags,
      });

      logger.log("Post analysis complete:", analysis.analysis);
      return analysis;
    } catch (err) {
      logger.error("Error analyzing post with AI:", err);
    }
  }

  /**
   * Searches for a hashtag and analyzes posts containing that hashtag
   * @param hashtag - Hashtag to search for (without the # symbol)
   * @param postsToAnalyze - Number of posts to analyze
   */
  async analyzeHashtagPosts(hashtag: string, postsToAnalyze = 5) {
    logger.log(`Analyzing posts with hashtag #${hashtag}`);

    // Navigate to hashtag search page
    await this.gotoUrl(`${INSTAGRAM_URL}/explore/tags/${hashtag}/`);
    await sleep(3000);

    // Wait for posts to load
    try {
      await this.page.waitForSelector("article a", { timeout: 10000 });
    } catch (err) {
      logger.error(`No posts found for hashtag #${hashtag}`);
      return [];
    }

    // Get post links
    const postLinks = await this.page.$$("article a[role='link']");

    if (postLinks.length === 0) {
      logger.log(`No posts found for hashtag #${hashtag}`);
      return [];
    }

    logger.log(`Found ${postLinks.length} posts with hashtag #${hashtag}`);

    const analyses = [];

    // Analyze posts
    for (let i = 0; i < Math.min(postsToAnalyze, postLinks.length); i++) {
      try {
        // Enter the post
        await this.tryPressButton(postLinks[i], `Post ${i + 1}`, 5000);

        // Analyze the post
        const analysis = await this.analyzePost();

        if (analysis) {
          analyses.push(analysis);
          logger.log(`Successfully analyzed post ${i + 1}`);
        }

        // Exit the post
        await this.tryPressCloseButton();
        await sleep(2000);
      } catch (err) {
        logger.error(`Error analyzing post ${i + 1}:`, err);
        await this.tryPressCloseButton();
        await sleep(2000);
      }
    }

    return analyses;
  }
}
