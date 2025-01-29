import { ElementHandle, Page } from "puppeteer";
import {
  escapeXpathStr,
  getUserPageUrl,
  logger,
  sleep,
  sleepFixed,
} from "../utils.ts";
import { join } from "@std/path/join";
import { INSTAGRAM_URL } from "../const.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { inject, injectable } from "inversify";
import { Browser } from "./browser.ts";
import { Browser as PuppetterBrowser } from "puppeteer";
import { FollowedUser, PageJson, UnfollowedUser, UserData } from "../types.ts";
import { TYPES } from "../symbols.ts";
import { Database } from "./db.ts";
import { ChecksService } from "./checksService.ts";
import { OptionsRepository } from "./optionsRepository.ts";
import { createCursor, GhostCursor } from "ghost-cursor";

@injectable()
export class PageService {
  @inject(TYPES.Database)
  db: Database;
  @inject(TYPES.ChecksService)
  checksService: ChecksService;
  @inject(TYPES.OptionsRepository)
  optionsRepository: OptionsRepository;

  page: Page;
  browser: PuppetterBrowser;
  username: string;
  userDataCache: Record<string, UserData> = {};
  dailyFollowedUsers: string[] = [];
  dailyUnfollowedUsers: string[] = [];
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
    this.dailyFollowedUsers = [];
    this.dailyUnfollowedUsers = [];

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
      fs.ensureDirSync(
        join(Deno.env.get("SCREENSHOTS_PATH") as string, this.username),
      );
      const fileName = `${new Date().toUTCString()}.jpg`;
      logger.log("Taking screenshot", fileName);
      await this.page.screenshot({
        path: join(
          Deno.env.get("SCREENSHOTS_PATH") as string,
          this.username,
          fileName,
        ),
        type: "jpeg",
        quality: 30,
      });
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
      `header button::-p-text(${escapeXpathStr(text)})`,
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
      waitUntil: ["load", "domcontentloaded", "networkidle0"],
    });
  }

  async homeLogoHandler() {
    return await this.page.$('a[href="/"]');
  }

  async goHome() {
    await this.tryPressButton(await this.homeLogoHandler(), "Home logo");
    if (this.page.url() === `${INSTAGRAM_URL}/`) return;

    logger.warn("Failed to go home, retrying");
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

  async gotoWithRetry(url: string, maxAttempts = 3) {
    for (let attempt = 1;; attempt += 1) {
      logger.log(`Goto ${url}`);
      const response = await this.gotoUrl(url);

      if (!response) continue;

      const status = response.status();
      logger.log("Page loaded");
      await sleep(2000);

      // https://www.reddit.com/r/Instagram/comments/kwrt0s/error_560/
      // https://github.com/mifi/instauto/issues/60
      if (![560, 429].includes(status)) return status;

      if (attempt >= maxAttempts) {
        throw new Error(
          `Navigate to user failed after ${maxAttempts} attempts, last status: ${status}`,
        );
      }

      logger.info(`Got ${status} - Retrying request later...`);
      if (status === 429) {
        logger.warn(
          "429 Too Many Requests could mean that Instagram suspects you're using a bot. You could try to use the Instagram Mobile app from the same IP for a few days first",
        );
      }
      await sleep((attempt + 1) * 30 * 60 * 1000);
    }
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
   * @param params - The parameters for processing stories.
   * @param params.follower - The username of the follower whose stories are to be processed.
   * @param params.numberOfStoriesToLike - The number of stories to like.
   * @param params.likeRatio - The ratio of stories to like (default is 0.4).
   */
  async processStories({
    follower,
    numberOfStoriesToLike,
    likeRatio = 0.4,
  }: {
    follower: string;
    numberOfStoriesToLike: number;
    likeRatio?: number;
  }) {
    let likedStories = 0;
    let storiesViewed = 0;

    const hasStory = await this.clickStoryIfHas(follower);
    if (!hasStory) return;

    while (likedStories < numberOfStoriesToLike || storiesViewed < 5) {
      await this.pauseStory();

      // Randomly like stories based on likeRatio
      if (Math.random() < likeRatio) {
        const liked = await this.tryPressLikeButton();
        if (liked) {
          this.db.addLikedStory({
            username: follower,
            time: new Date().getTime(),
          });
          likedStories++;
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
      const didButtonChangeState =
        !!(await likeButton.$('svg[aria-label="Unlike"]'));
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

  async clickStoryIfHas(
    username: string,
  ) {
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
      const didButtonChangeState =
        !!(await likeButton.$('svg[aria-label="Play"]'));
      logger.warn("Did button change state?", didButtonChangeState);

      await sleep(2000);
      return didButtonChangeState;
    }
    logger.log("Pause button not found");
    return false;
  }

  async findUnfollowConfirmButton() {
    let elementHandles = await this.page.$(
      `button::-p-text(${escapeXpathStr("Unfollow")})`,
    );
    if (elementHandles) return elementHandles;

    // https://github.com/mifi/SimpleInstaBot/issues/191
    elementHandles = await this.page.$(
      `button[role="button"]::-p-text(${escapeXpathStr("Unfollow")})`,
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

  // TODO delete this function and replace it with a better one
  async navigateToUser(username: string) {
    if (this.isAlreadyOnUserPage(username)) return true;

    // logger.log('navigating from', page.url(), 'to', url);
    logger.log(`Navigating to user ${username}`);

    const url = getUserPageUrl(username);
    const status = await this.gotoWithRetry(url);
    if (status === 404) {
      logger.warn("User page returned 404");
      return false;
    }

    if (status === 200) {
      // logger.log('Page returned 200 ☑️');
      // some pages return 200 but nothing there (I think deleted accounts)
      // https://github.com/mifi/SimpleInstaBot/issues/48
      // example: https://www.instagram.com/victorialarson__/
      // so we check if the page has the user's name on it
      const elementHandle = await this.page.$(
        `span::-p-text(${escapeXpathStr(username)})`,
      );
      if (!elementHandle) logger.warn(`Cannot find text "${username}" on page`);
      return !!elementHandle;
    }

    throw new Error(`Navigate to user failed with status ${status}`);
  }

  async navigateToUserWithCheck(username: string) {
    if (!(await this.navigateToUser(username))) {
      await this.takeScreenshot();
      throw new Error("User not found");
    }
  }

  async navigateToUserAndGetData(username: string) {
    const cachedUserData = this.userDataCache[username];

    if (this.isAlreadyOnUserPage(username)) {
      // assume we have data
      return cachedUserData;
    }

    if (cachedUserData != null) {
      // if we already have userData, just navigate
      await this.navigateToUserWithCheck(username);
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
          `Unable to get user data from page (${err.name}) - This is normal`,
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
          this.navigateToUserWithCheck(username),
          // page.waitForNavigation({ waitUntil: 'networkidle0' }),
        ]);

        const json = JSON.parse(await foundResponse.text());
        return json.data.user as UserData;
      } finally {
        clearTimeout(t);
      }
    };

    logger.log("Trying to get user data from HTML");

    await this.navigateToUserWithCheck(username);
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
    await this.navigateToUserWithCheck(username);
    const elementHandle = await this.findFollowButton();

    if (!elementHandle) {
      if (await this.findUnfollowButton()) {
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

      await this.checkActionBlocked();

      const elementHandle2 = await this.findUnfollowButton();

      // Don't want to retry this user over and over in case there is an issue https://github.com/mifi/instauto/issues/33#issuecomment-723217177
      const entry: FollowedUser = {
        username,
        time: new Date().getTime(),
        failed: elementHandle2 ? 0 : 1,
      };

      await this.db.addPrevFollowedUser(entry);
      this.dailyFollowedUsers.push(username);

      if (!elementHandle2) {
        logger.log("Button did not change state - Sleeping 1 min");
        await this.takeScreenshot();
        await sleep(60000);
        throw new Error("Button did not change state");
      }
    }

    await sleep(1000);
  }

  // See https://github.com/timgrossmann/InstaPy/pull/2345
  // https://github.com/timgrossmann/InstaPy/issues/2355
  async unfollowUser(username: string) {
    await this.navigateToUserWithCheck(username);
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

    if (!Deno.env.get("DRY_RUN")) {
      if (elementHandle) {
        await elementHandle.click();
        await sleep(1000);
        const confirmHandle = await this.findUnfollowConfirmButton();
        if (confirmHandle) await confirmHandle.click();

        await sleep(5000);

        await this.checkActionBlocked();

        const elementHandle2 = await this.findFollowButton();
        if (!elementHandle2) {
          throw new Error("Unfollow button did not change state");
        }
      }

      await this.db.addPrevUnfollowedUser(res);
      this.dailyUnfollowedUsers.push(username);
    }

    await sleep(1000);

    return res;
  }

  safelyUnfollowUserList = async (
    usersToUnfollow: AsyncGenerator<string[]>,
    limit: number,
    condition = async (username: string) => await true,
  ) => {
    logger.log("Unfollowing users, up to limit", limit);

    let peopleProcessed = 0; // Number of people processed
    let peopleUnfollowed = 0; // Number of people actually unfollowed (button pressed)

    for await (const listOrUsername of usersToUnfollow) {
      // backward compatible:
      const list = Array.isArray(listOrUsername)
        ? listOrUsername
        : [listOrUsername];

      for (const username of list) {
        if (await condition(username)) {
          try {
            const userFound = await this.navigateToUser(username);

            if (!userFound) {
              // to avoid repeatedly unfollowing failed users, flag them as already unfollowed
              logger.log("User not found for unfollow");
              await this.db.addPrevUnfollowedUser({
                username,
                time: new Date().getTime(),
                no_action_taken: 1,
              });
              this.dailyUnfollowedUsers.push(username);
              await sleep(3000);
            } else {
              const { no_action_taken } = await this.unfollowUser(username);

              if (no_action_taken) {
                await sleep(3000);
              } else {
                await sleep(15000);
                peopleUnfollowed += 1;

                if (peopleUnfollowed % 10 === 0) {
                  logger.log(
                    "Have unfollowed 10 users since last break. Taking a break",
                  );
                  await sleep(10 * 60 * 1000, 0.1);
                }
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
    }

    logger.log("Done with unfollowing", peopleProcessed, peopleUnfollowed);

    return peopleUnfollowed;
  };

  async followUserRespectingRestrictions({
    username,
  }: {
    username: string;
  }) {
    const {
      followUserMaxFollowers,
      followUserMaxFollowing,
      followUserMinFollowers,
      followUserMinFollowing,
      followUserRatioMax,
      followUserRatioMin,
      shouldFollowUser,
      skipPrivate,
    } = this.optionsRepository.getOptions();

    if (await this.db.getPrevFollowedUser(username)) {
      logger.log("Skipping already followed user", username);
      return false;
    }

    const graphqlUser = await this.navigateToUserAndGetData(username);

    if (!graphqlUser) {
      logger.error("Failed to get user data, skipping", username);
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
    } = graphqlUser;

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
      typeof shouldFollowUser === "function" &&
      shouldFollowUser({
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

    await this.followUser(username);

    await sleep(30000);
    await this.checksService.throttle();

    return true;
  }

  safelyFollowUserList = async ({
    users,
    skipPrivate,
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
        await this.followUserRespectingRestrictions({
          username,
          skipPrivate,
        });
      } catch (err) {
        logger.error(`Failed to follow user ${username}, continuing`, err);
        await this.takeScreenshot();
        await sleep(20000);
      }
    }
  };

  async doesUserFollowMe(username: string, myUserId: string) {
    const { username: myUsername } = this.optionsRepository.getOptions();
    try {
      logger.info("Checking if user", username, "follows us");
      const { id: userId } = await this.navigateToUserAndGetData(username);

      const elementHandles = await this.page.$(
        `a::-p-text(${escapeXpathStr("following")})[href*='/following']`,
      );
      if (!elementHandles) throw new Error("Following button not found");

      const [foundResponse] = await Promise.all([
        this.page.waitForResponse((response) => {
          const request = response.request();
          return (
            request.method() === "GET" &&
            new RegExp(
              `instagram.com/api/v1/friendships/${userId}/following/`,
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
          String(user.pk) === String(myUserId) || user.username === myUsername,
      ); // If they follow us, we will show at the top of the list
    } catch (err) {
      logger.error("Failed to check if user follows us", err);
      return undefined;
    }
  }

  async tryLogin() {
    await this.tryAcceptCookies();

    if (!(await this.isLoggedIn())) {
      const { username, password } = this.optionsRepository.getOptions();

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
        await this.page.$(
          `button::-p-text(${escapeXpathStr("Log In")})`,
        ),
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

      for (;;) {
        const didClickLogin = await this.tryClickLogin();
        if (didClickLogin) break;
        logger.warn(
          "Login button not found. Maybe you can help me click it? And also report an issue on github with a screenshot of what you're seeing :)",
        );
        await this.takeScreenshot();
        await sleep(6000);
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
      await this.page.$(
        `button::-p-text(${escapeXpathStr("Save Info")})`,
      ),
      "Login info dialog: Save Info",
    );
    // May sometimes be "Save info" too? https://github.com/mifi/instauto/pull/70
    await this.tryPressButton(
      await this.page.$(
        `button::-p-text(${escapeXpathStr("Save info")})`,
      ),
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

  async goToUser(username: string) {
    if (this.isAlreadyOnUserPage(username)) return;

    await this.goHome();

    const searchButton = await this.page.waitForSelector(
      'svg[aria-label="Search"]',
    );
    await this.tryPressButton(searchButton, "Search button");

    // Wait for the search input to appear and type the username
    const searchInput = await this.page.waitForSelector(
      'input[aria-label="Search input"]',
    );
    if (!searchInput) {
      throw new Error("Search input not found");
    }
    await searchInput.type(username, { delay: 100 });

    await sleep(2000);

    const userLink = await this.page.waitForSelector(
      `a[role="link"][href="/${username}/"]`,
    );
    if (userLink) {
      await this.tryPressButton(userLink, "User link");
    } else {
      logger.log("User link not found for" + username);
      logger.log("navigating to " + username + " using url");
      await this.page.goto(`https://www.instagram.com/${username}/`);
    }

    if (this.page.url() === `${INSTAGRAM_URL}/${username}/`) {
      logger.log("Successfully navigated to", username);
    } else {
      logger.log("User link not found for" + username);
      logger.log("navigating to " + username + " using url");
      await this.page.goto(`https://www.instagram.com/${username}/`);
    }
  }

  async sendMessageToUser(username: string): Promise<boolean> {
    try {
      // Navigate to the user's account
      await this.goToUser(username);
      logger.log(`Navigated to ${username}'s account`);

      // Wait for the page to load and locate the "Message" button
      const writeButton = await this.page.waitForSelector(
        `div::-p-text(${escapeXpathStr("Message")})`,
      );
      await this.tryPressButton(writeButton, "Write button");
      logger.log("Entered the message page for", username);

      // Turning off notifications
      await this.tryTurnOffNotifications();

      // Wait for the message input to appear
      const messageInput = await this.page.waitForSelector(
        'div[role="textbox"]',
      );
      if (!messageInput) {
        throw new Error("Message input not found");
      }
      await this.tryPressButton(messageInput, "Message input");

      // Type the message
      const message = this.optionsRepository.getMessage();
      await messageInput.type(message, { delay: 100 });

      // Locate and click the send button
      const sendButton = await this.page.$(
        `div::-p-text(${escapeXpathStr("Send")})`,
      );
      if (!sendButton) {
        throw new Error("Send button not found");
      }
      await this.tryPressButton(sendButton, "Send button");
      logger.log("Message sent successfully");

      return true;
    } catch (error) {
      console.error("Error sending message:", error);
      return false;
    }
  }

  /** A lot of buttons are created in a very specific way.
    They are divs with role="button" that contain an svg element.
    Therefore it's not possible to click only SVG element because sometimes it does not trigger events.
    This function finds the button that contains the svg element and clicks it.
  */
  async getIgButton(
    {
      selector,
      wrapper = this.page,
      buttonDescription,
    }: {
      selector: string;
      wrapper?: ElementHandle | Page;
      buttonDescription: string;
    },
  ) {
    const potentialWrapperButtons = await wrapper.$$('div[role="button"]');
    const svgButtons = await Promise.all(
      potentialWrapperButtons.map((el) => el.$(selector)),
    );
    const [button] = potentialWrapperButtons.filter(
      (_el, index) => {
        return !!svgButtons[index];
      },
    );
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
  async clickIgButton(
    options: {
      selector: string;
      wrapper?: ElementHandle | Page;
      buttonDescription: string;
    },
  ) {
    const button = await this.getIgButton(options);

    if (!button) {
      logger.log(`${options.buttonDescription} not found`);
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
}
