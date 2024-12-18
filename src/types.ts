export interface InstagramBotOptions {
  instagramBaseUrl?: string;
  cookiesPath?: string;

  username: string;
  password: string;
  enableCookies?: boolean;

  randomizeUserAgent?: boolean;
  userAgent?: string;

  maxFollowsPerHour?: number;
  maxFollowsPerDay?: number;

  maxLikesPerDay?: number;

  followUserRatioMin?: number;
  followUserRatioMax?: number;
  followUserMaxFollowers?: number | null;
  followUserMaxFollowing?: number | null;
  followUserMinFollowers?: number | null;
  followUserMinFollowing?: number | null;

  shouldFollowUser?: ((username: string) => boolean) | null;
  shouldLikeMedia?: ((mediaId: string) => boolean) | null;

  dontUnfollowUntilTimeElapsed?: number;

  excludeUsers?: string[];

  dryRun?: boolean;

  screenshotOnError?: boolean;
  screenshotsPath?: string;

  logger?: Console;
}
