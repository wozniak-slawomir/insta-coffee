import { InstaCoffeeOptions } from "../types.ts";

export const SECOND_MS = 1000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export const OPENAI_KEYWORDS_ASSISTANT_ID = "asst_PYcQtHwEJRTOtaNsyqfR54G2";
export const OPENAI_MATCH_ASSISTANT_ID = "asst_249pAyhfGvM414HjqrT5CxOR";
export const INSTAGRAM_URL = "https://www.instagram.com";
export const APP_NAME = "InstaCoffee";
export const SMS_API_URL = "https://api2.smsplanet.pl/sms";
export const FOLLOWERS_BATCH_AMOUNT = 10;
export const NUMBER_OF_POSTS_TO_ANALYZE_BY_AI = 3;
export const REQUEST_EXCEED_MESSAGE = "DOCTYPE";
export const REQUEST_EXCEED_SLEEP_TIME = MINUTE_MS * 20;

export const OPTIONS_DEFAULTS: Partial<InstaCoffeeOptions> = {
  // Global limit that prevents follow or unfollows (total) to exceed this number over a sliding window of one day:
  maxFollowsPerDay: 15,
  // Global limit that prevents follow or unfollows (total) to exceed this number over a sliding window of one hour:
  maxFollowsPerHour: 10,
  maxLikesPerDay: 30,
  // Don't follow users that have a followers / following ratio less than this:
  followUserRatioMin: 0.2,
  followUserRatioMax: 4.0,
  // Don't follow users who have more followers than this:
  followUserMaxFollowers: null,
  // Don't follow users who follow more people than this:
  followUserMaxFollowing: null,
  // Don't follow users who have less followers than this:
  followUserMinFollowers: 100,
  // Don't follow users who have more people following them than this:
  followUserMinFollowing: null,
  // Don't follow users who have a post count less than this:
  followUserMinPosts: 3,
  // Don't follow users who have a post count more than this:
  followUserMaxPosts: null,

  storyLikePerUser: 3,
  maxStoryLikePerDay: 15,

  blacklist: ["onlyfans", "sex", "seks", "😈", "🍆", "porn"],

  dontUnfollowUntilTimeElapsed: WEEK_MS,
  unfollowNonMutualAmount: 10,

  // Usernames that we should not touch, e.g. your friends and actual followings
  excludeUsers: [],
};

export const MY_EMAIL_SIGNATURE = `Slawomir Wozniak <${
  Deno.env.get(
    "MY_EMAIL",
  )
}>`;

export const USERS_WHO_LIKED_CONTENT_QUERY_HASH =
  "d5d763b1e2acf209d62d22d184488e57";
export const GET_FOLLOWERS_QUERY_HASH = "37479f2b8209594dde7facb0d904896a";
export const GET_FOLLOWING_QUERY_HASH = "58712303d941c6855d4e888c5f0cd22f";
export const MAX_ERRORS = 5;
