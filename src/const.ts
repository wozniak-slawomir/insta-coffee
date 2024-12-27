export const INSTAGRAM_URL = "https://www.instagram.com";
export const SCREENSHOTS_PATH = "/app/instagram-bot/screenshots";
export const APP_BASE_PATH = "/app/instagram-bot";
export const LOGS_PATH = "/app/instagram-bot/logs";

export const OPTIONS_DEFAULTS = {
  maxFollowsPerDay: 150,
  maxFollowsPerHour: 20,
  maxLikesPerDay: 30,
  followUserRatioMin: 0.2,
  followUserRatioMax: 4.0,
};

export const MY_EMAIL_SIGNATURE = `Slawomir Wozniak <${Deno.env.get(
  "MY_EMAIL"
)}>`;
