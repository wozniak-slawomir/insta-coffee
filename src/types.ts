export interface InstagramBotOptions {
  username: string;
  password: string;
  enableCookies?: boolean;
  followersBatchAmount: number;

  userAgent?: string;

  maxFollowsPerHour: number;
  maxFollowsPerDay: number;
  maxLikesPerDay: number;

  followUserRatioMin: number;
  followUserRatioMax: number;
  followUserMaxFollowers: number | null;
  followUserMaxFollowing: number | null;
  followUserMinFollowers: number | null;
  followUserMinFollowing: number | null;

  shouldFollowUser?: (args: ShouldFollowUserArgs) => boolean;
  shouldLikeMedia?: (mediaId: string) => boolean;

  // NOTE: The dontUnfollowUntilTimeElapsed option is ONLY for the unfollowNonMutualFollowers function
  // This specifies the time during which the bot should not touch users that it has previously followed (in milliseconds)
  // After this time has passed, it will be able to unfollow them again.
  dontUnfollowUntilTimeElapsed?: number;

  excludeUsers: string[];
  usersToFollow: string[];
  emailToNotify: string;
  skipPrivate?: boolean;
}

export interface ShouldFollowUserArgs {
  username?: string;
  isVerified?: boolean;
  isBusinessAccount?: boolean;
  isProfessionalAccount?: boolean;
  fullName?: string;
  biography?: string;
  profilePicUrlHd?: string;
  externalUrl?: string;
  businessCategoryName?: string;
  categoryName?: string;
}

export const EnvSchema = {
  TAKE_SCREENSHOTS: {
    type: Boolean,
    required: false,
  },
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
  MAILSERVER_PORT: {
    type: Number,
    required: true,
  },
  MAILSERVER_HOST: {
    type: String,
    required: true,
  },
  SCREENSHOTS_PATH: {
    type: String,
    required: true,
  },
  APP_BASE_PATH: {
    type: String,
    required: true,
  },
  LOGS_PATH: {
    type: String,
    required: true,
  },
  RUN_IMMEDIATELY: {
    type: Boolean,
    required: false,
  },
} as const;

export type EnvSchemaKey = keyof typeof EnvSchema;
export type EnvValues = {
  TAKE_SCREENSHOTS?: boolean;
  DRY_RUN?: boolean;
  RUN_IMMEDIATELY?: boolean;
  MY_EMAIL: string;
  MAIL_HOST: string;
  MAIL_PASSWORD: string;
  SENDER_EMAIL: string;
  CHROME_PATH: string;
  MAILSERVER_PORT: number;
  MAILSERVER_HOST: string;
  SCREENSHOTS_PATH: string;
  APP_BASE_PATH: string;
  LOGS_PATH: string;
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

export interface PageJson {
  data: {
    user: {
      edge_followed_by?: SubProp;
      edge_follow?: SubProp;
    };
  };
  extensions: {
    is_final: boolean;
  };
  status: string;
}

export interface SubProp {
  count: number;
  page_info: { has_next_page: boolean; end_cursor: string };
  edges: {
    node: {
      id: string;
      username: string;
      full_name: string;
      profile_pic_url: string;
      is_verified: boolean;
      followed_by_viewer: boolean;
      requested_by_viewer: boolean;
    };
  }[];
}

export interface Stats {
  followers: number;
  date: number;
}
