export interface InstaCoffeeOptions {
  username: string;
  password?: string;
  enableCookies?: boolean;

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
  followUserMinPosts: number | null;
  followUserMaxPosts: number | null;

  storyLikePerUser: number;
  maxStoryLikePerDay: number;

  shouldFollowUser?: (args: ShouldFollowUserArgs) => boolean;
  shouldLikeMedia?: (mediaId: string) => boolean;

  keywords: string[];
  blacklist: string[];

  // NOTE: The dontUnfollowUntilTimeElapsed option is ONLY for the unfollowNonMutualFollowers function
  // This specifies the time during which the app should not touch users that it has previously followed (in milliseconds)
  // After this time has passed, it will be able to unfollow them again.
  dontUnfollowUntilTimeElapsed: number;
  unfollowNonMutualAmount: number;

  excludeUsers: string[];
  usersToFollow: string[];
  emailToNotify: string;
  skipPrivate?: boolean;
  message: string;
}

export interface ShouldFollowUserArgs {
  username: string | null;
  isVerified: boolean | null;
  isBusinessAccount: boolean | null;
  isProfessionalAccount: boolean | null;
  fullName: string | null;
  biography: string | null;
  profilePicUrlHd: string | null;
  externalUrl: string | null;
  businessCategoryName: string | null;
  categoryName: string | null;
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
  SMS_RECEIVER: {
    type: String,
    required: false,
  },
  SMS_API_TOKEN: {
    type: String,
    required: false,
  },
  DONT_REMOVE_SENSITIVE_DATA: {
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

export interface LikedStory {
  username: string;
  time: number;
}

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

export interface RuntimeStats {
  duration: number;
  day: Date;
}

export interface UserData {
  ai_agent_type: null | string;
  biography: string;
  bio_links: any[];
  fb_profile_biolink: null | string;
  biography_with_entities: { raw_text: string; entities: any[] };
  blocked_by_viewer: boolean;
  restricted_by_viewer: boolean;
  country_block: boolean;
  eimu_id: string;
  external_url: null | string;
  external_url_linkshimmed: null | string;
  edge_followed_by: { count: number };
  fbid: string;
  followed_by_viewer: boolean;
  edge_follow: { count: number };
  follows_viewer: boolean;
  full_name: string;
  group_metadata: null | string;
  has_ar_effects: boolean;
  has_clips: boolean;
  has_guides: boolean;
  has_chaining: boolean;
  has_channel: boolean;
  has_blocked_viewer: boolean;
  highlight_reel_count: number;
  has_requested_viewer: boolean;
  hide_like_and_view_counts: boolean;
  id: string;
  is_business_account: boolean;
  is_professional_account: boolean;
  is_supervision_enabled: boolean;
  is_guardian_of_viewer: boolean;
  is_supervised_by_viewer: boolean;
  is_supervised_user: boolean;
  is_embeds_disabled: boolean;
  is_joined_recently: boolean;
  guardian_id: null | string;
  business_address_json: null | string;
  business_contact_method: string;
  business_email: null | string;
  business_phone_number: null | string;
  business_category_name: null | string;
  overall_category_name: null | string;
  category_enum: null | string;
  category_name: null | string;
  is_private: boolean;
  is_verified: boolean;
  is_verified_by_mv4b: boolean;
  is_regulated_c18: boolean;
  edge_mutual_followed_by: { count: number; edges: any[] };
  pinned_channels_list_count: number;
  profile_pic_url: string;
  profile_pic_url_hd: string;
  requested_by_viewer: boolean;
  should_show_category: boolean;
  should_show_public_contacts: boolean;
  show_account_transparency_details: boolean;
  transparency_label: null | string;
  transparency_product: null | string;
  username: string;
  connected_fb_page: null | string;
  pronouns: string[];
  edge_owner_to_timeline_media: {
    count: number;
    page_info: { has_next_page: boolean; end_cursor: string };
    edges: any[];
  };
}

export interface UserFollowingProfile {
  pk: string;
  pk_id: string;
  id: string;
  username: string;
  full_name: string;
  is_private: boolean;
  fbid_v2: string;
  third_party_downloads_enabled: number;
  strong_id__: string;
  profile_pic_id: string;
  profile_pic_url: string;
  is_verified: boolean;
  has_anonymous_profile_picture: boolean;
  account_badges: any[];
  latest_reel_media: number;
  is_favorite: boolean;
}
