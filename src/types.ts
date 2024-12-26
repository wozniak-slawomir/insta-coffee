export interface InstagramBotOptions {
  username: string;
  password: string;
  enableCookies?: boolean;

  randomizeUserAgent?: boolean;
  userAgent?: string;

  maxFollowsPerHour: number;
  maxFollowsPerDay: number;

  maxLikesPerDay?: number;

  followUserRatioMin: number;
  followUserRatioMax: number;
  followUserMaxFollowers: number | null;
  followUserMaxFollowing: number | null;
  followUserMinFollowers: number | null;
  followUserMinFollowing: number | null;

  shouldFollowUser?: ((username: string) => boolean) | null;
  shouldLikeMedia?: ((mediaId: string) => boolean) | null;

  // NOTE: The dontUnfollowUntilTimeElapsed option is ONLY for the unfollowNonMutualFollowers function
  // This specifies the time during which the bot should not touch users that it has previously followed (in milliseconds)
  // After this time has passed, it will be able to unfollow them again.
  dontUnfollowUntilTimeElapsed?: number;

  excludeUsers?: string[];
}

export const EnvSchema = {
  INSTAGRAM_USERNAME: {
    type: String,
    required: true,
  },
  INSTAGRAM_PASSWORD: {
    type: String,
    required: true,
  },
  MAX_FOLLOWS_PER_HOUR: {
    type: Number,
    required: false,
  },
  MAX_FOLLOWS_PER_DAY: {
    type: Number,
    required: false,
  },
  MAX_LIKES_PER_DAY: {
    type: Number,
    required: false,
  },
  FOLLOW_USER_RATIO_MIN: {
    type: Number,
    required: false,
  },
  FOLLOW_USER_RATIO_MAX: {
    type: Number,
    required: false,
  },
  USERS_TO_FOLLOW: {
    type: Array,
    required: true,
  },
  DRY_RUN: {
    type: Boolean,
    required: false,
  },
  FOLLOWERS_BATCH_AMOUNT: {
    type: Number,
    required: false,
  },
  CHROME_PATH: {
    type: String,
    required: true,
  },
} as const;

export type EnvSchemaKey = keyof typeof EnvSchema;
export type EnvValues = {
  INSTAGRAM_USERNAME: string;
  INSTAGRAM_PASSWORD: string;
  USERS_TO_FOLLOW: string[];
  MAX_FOLLOWS_PER_HOUR?: number;
  MAX_FOLLOWS_PER_DAY?: number;
  MAX_LIKES_PER_DAY?: number;
  FOLLOW_USER_RATIO_MIN?: number;
  FOLLOW_USER_RATIO_MAX?: number;
  DRY_RUN?: boolean;
  FOLLOWERS_BATCH_AMOUNT?: number;
  CHROME_PATH: string;
};

export interface LikedPhoto {
  username: string;
  href: string;
  time: number;
}

export interface FollowedUser {
  username: string;
  time: number;
  failed: number;
}

export interface UnfollowedUser {
  username: string;
  time: number;
  no_action_taken: number;
}
