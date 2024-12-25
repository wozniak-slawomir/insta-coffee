import { InstagramBotOptions } from "./types.ts";
import "@std/dotenv/load";
import { Instauto } from "./index.ts";
import { validateEnv, logger, sleep } from "./utils.ts";
import schedule from "node-schedule";
import { OPTIONS_DEFAULTS, MY_EMAIL_SIGNATURE } from "./const.ts";
import { sendMail } from "./services/mail.ts";

validateEnv(Deno.env);

const options: InstagramBotOptions = {
  username: Deno.env.get("INSTAGRAM_USERNAME") as string, // Note validateEnv func above.
  password: Deno.env.get("INSTAGRAM_PASSWORD") as string,

  // Global limit that prevents follow or unfollows (total) to exceed this number over a sliding window of one hour:
  maxFollowsPerHour:
    parseInt(Deno.env.get("MAX_FOLLOWS_PER_HOUR") ?? "", 10) ||
    OPTIONS_DEFAULTS.maxFollowsPerHour,
  // Global limit that prevents follow or unfollows (total) to exceed this number over a sliding window of one day:
  maxFollowsPerDay:
    parseInt(Deno.env.get("MAX_FOLLOWS_PER_DAY") ?? "", 10) ||
    OPTIONS_DEFAULTS.maxFollowsPerDay,
  // (NOTE setting the above parameters too high will cause temp ban/throttle)

  maxLikesPerDay:
    parseInt(Deno.env.get("MAX_LIKES_PER_DAY") ?? "", 10) ||
    OPTIONS_DEFAULTS.maxLikesPerDay,

  // Don't follow users that have a followers / following ratio less than this:
  followUserRatioMin:
    parseFloat(Deno.env.get("FOLLOW_USER_RATIO_MIN") ?? "") ||
    OPTIONS_DEFAULTS.followUserRatioMin,
  // Don't follow users that have a followers / following ratio higher than this:
  followUserRatioMax:
    parseFloat(Deno.env.get("FOLLOW_USER_RATIO_MAX") ?? "") ||
    OPTIONS_DEFAULTS.followUserRatioMax,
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

const app = async () => {
  logger.log("Starting bot for:", options.username);
  const instauto = await Instauto(options);

  await sendMail({
    receiver: MY_EMAIL_SIGNATURE,
    usersFollowed: instauto.dailyFollowedUsers(),
    usersUnfollowed: instauto.dailyUnfollowedUsers(),
    postsLiked: instauto.dailyLikedPhotos(),
  });

  // This can be used to unfollow people:
  // Will unfollow auto-followed AND manually followed accounts who are not following us back, after some time has passed
  // The time is specified by config option dontUnfollowUntilTimeElapsed
  // await instauto.unfollowNonMutualFollowers();
  // await instauto.sleep(10 * 60 * 1000);

  // Unfollow previously auto-followed users (regardless of whether or not they are following us back)
  // after a certain amount of days (2 weeks)
  // Leave room to do following after this too (unfollow 2/3 of maxFollowsPerDay)
  const unfollowedCount = await instauto.unfollowOldFollowed({
    ageInDays: 14,
    limit: options.maxFollowsPerDay * (2 / 3),
  });

  if (unfollowedCount > 0) await sleep(10 * 60 * 1000);

  // List of usernames that we should follow the followers of, can be celebrities etc.
  const usersToFollowFollowersOf =
    Deno.env.get("USERS_TO_FOLLOW")?.split(",") ?? [];

  // Now go through each of these and follow a certain amount of their followers
  await instauto.followUsersFollowers({
    usersToFollowFollowersOf,
    maxFollowsTotal: options.maxFollowsPerDay - unfollowedCount,
    skipPrivate: true,
    enableLikeImages: true,
    likeImagesMax: 3,
  });

  await sleep(60 * 1000);

  logger.log("Done running for: ", options.username);

  await sendMail({
    receiver: MY_EMAIL_SIGNATURE,
    usersFollowed: instauto.dailyFollowedUsers(),
    usersUnfollowed: instauto.dailyUnfollowedUsers(),
    postsLiked: instauto.dailyLikedPhotos(),
  });
};

try {
  logger.log("Setting up cron");
  const rule = new schedule.RecurrenceRule();
  rule.hour = 8;

  schedule.scheduleJob(rule, app);

  await app();
} catch (err) {
  console.error(err);
}
