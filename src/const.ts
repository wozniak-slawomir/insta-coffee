export const INSTAGRAM_URL = "https://www.instagram.com";
export const SCREENSHOTS_PATH = "/app/instagram-bot/screenshots";
export const APP_BASE_PATH = "/app/instagram-bot";
export const LOGS_PATH = "/app/instagram-bot/logs";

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
  // Custom logic filter for user follow
  shouldFollowUser: null,
  /* Example to skip bussiness accounts
  shouldFollowUser: function (data) {
    console.log('isBusinessAccount:', data.isBusinessAccount);
    return !data.isBusinessAccount;
  }, */
  /* Example to skip accounts with 'crypto' & 'bitcoin' in their bio or username
  shouldFollowUser: function (data) {
    console.log('username:', data.username, 'biography:', data.biography);
    var keywords = ['crypto', 'bitcoin'];
    if (keywords.find(v => data.username.includes(v)) !== undefined || keywords.find(v => data.biography.includes(v)) !== undefined) {
      return false;
    }
    return true;
  }, */

  // Custom logic filter for liking media
  shouldLikeMedia: null,

  // Usernames that we should not touch, e.g. your friends and actual followings
  excludeUsers: [],
};

export const MY_EMAIL_SIGNATURE = `Slawomir Wozniak <${Deno.env.get(
  "MY_EMAIL"
)}>`;
