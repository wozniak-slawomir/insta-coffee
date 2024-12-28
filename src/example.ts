import { InstagramBotOptions } from "./types.ts";
import "@std/dotenv/load";
import { Instauto } from "./index.ts";
import { validateEnv, logger, sleep } from "./utils.ts";
import schedule from "node-schedule";
import { OPTIONS_DEFAULTS, MY_EMAIL_SIGNATURE } from "./const.ts";
import { sendMail } from "./services/mail.ts";
import users from "../users.ts";

validateEnv(Deno.env);

const app = async () => {
  for (let i = 0; i < users.length; i++) {
    const options: InstagramBotOptions = {
      ...OPTIONS_DEFAULTS,
      ...users[i],
    };
    logger.log("Starting bot for:", options.username);
    const instauto = await Instauto(options);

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

    // Now go through each of these and follow a certain amount of their followers
    await instauto.followUsersFollowers({
      usersToFollowFollowersOf: options.usersToFollow,
      maxFollowsTotal: options.maxFollowsPerDay - unfollowedCount,
      skipPrivate: true,
      enableLikeImages: true,
      likeImagesMax: 3,
    });

    await sleep(60 * 1000);

    logger.log("Done running for: ", options.username);

    await sendMail({
      username: options.username,
      receiver: MY_EMAIL_SIGNATURE,
      usersFollowed: instauto.dailyFollowedUsers(),
      usersUnfollowed: instauto.dailyUnfollowedUsers(),
      postsLiked: instauto.dailyLikedPhotos(),
    });
  }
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
