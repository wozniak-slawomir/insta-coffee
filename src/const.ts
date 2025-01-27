export const INSTAGRAM_URL = "https://www.instagram.com";
export const APP_NAME = "InstaWizard";
export const SMS_API_URL = "https://api2.smsplanet.pl/sms";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;

export const OPTIONS_DEFAULTS = {
  // Global limit that prevents follow or unfollows (total) to exceed this number over a sliding window of one day:
  maxFollowsPerDay: 150,
  // Global limit that prevents follow or unfollows (total) to exceed this number over a sliding window of one hour:
  maxFollowsPerHour: 20,
  maxLikesPerDay: 30,
  // Don't follow users that have a followers / following ratio less than this:
  followUserRatioMin: 0.2,
  followUserRatioMax: 4.0,
  // Don't follow users who have more followers than this:
  followUserMaxFollowers: null,
  // Don't follow users who have more people following them than this:
  followUserMaxFollowing: null,
  // Don't follow users who have less followers than this:
  followUserMinFollowers: null,
  // Don't follow users who have more people following them than this:
  followUserMinFollowing: null,

  // Usernames that we should not touch, e.g. your friends and actual followings
  excludeUsers: [],
};

export const MY_EMAIL_SIGNATURE = `Slawomir Wozniak <${
  Deno.env.get(
    "MY_EMAIL",
  )
}>`;
