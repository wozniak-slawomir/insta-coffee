export interface InstagramBotOptions {
  username: string;
  password: string;
  enableCookies?: boolean;
  followersBatchAmount: number;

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
  usersToFollow: string[];
}

export const EnvSchema = {
  DRY_RUN: {
    type: Boolean,
    required: false,
  },
  MY_EMAIL: {
    type: String,
    required: true,
  },
  MAIL_HOST: {
    type: String,
    required: true,
  },
  MAIL_PASSWORD: {
    type: String,
    required: true,
  },
  SENDER_EMAIL: {
    type: String,
    required: true,
  },
  CHROME_PATH: {
    type: String,
    required: true,
  },
} as const;

export type EnvSchemaKey = keyof typeof EnvSchema;
export type EnvValues = {
  DRY_RUN?: boolean;
  MY_EMAIL: string;
  MAIL_HOST: string;
  MAIL_PASSWORD: string;
  SENDER_EMAIL: string;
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

export interface UserProfile {
  username: string;
  isVerified: boolean;
  isBusinessAccount: boolean;
  isProfessionalAccount: boolean;
  fullName: string;
  biography: string;
  profilePicUrlHd: string;
  externalUrl: string;
  businessCategoryName: string;
  categoryName: string;
}

export interface SharedData {
  config: {
    viewer: {
      username: string;
    };
  };
}
