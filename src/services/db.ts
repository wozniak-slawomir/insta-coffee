import { join } from "@std/path/join";
import sqlite3 from "npm:sqlite3";
import {
  FollowedUser,
  LikedPhoto,
  LikedStory,
  NotificationType,
  RuntimeStats,
  Stats,
  UnfollowedUser,
  UserEvent,
  UserNotification,
  WelcomeMessage,
} from "../types.ts";
import { getPrevMidnight, isToday, logger } from "../utils.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { injectable } from "inversify";
import { assert } from "@std/assert";
import { Database as DbType, open } from "sqlite";
import {
  CREATE_ALL_LOCAL_TABLES,
  CREATE_TABLE_KEYWORDS_USERS,
} from "../const/dbInitQueries.ts";

@injectable()
export class Database {
  db!: DbType;
  username!: string;
  globalDb!: DbType;

  /**
   * Initializes the local database for a new user
   * Creates the database file and the necessary tables.
   */
  async initNewDb(username: string) {
    this.username = username;

    const dbDir = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      this.username,
    );
    const dbPath = join(dbDir, "database.db");
    fs.ensureDirSync(dbDir);

    this.db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    });

    logger.log("Initializing local database");

    await this.db.exec(CREATE_ALL_LOCAL_TABLES);

    logger.log("Local database initialized");

    const globalDbPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "global.db",
    );

    this.globalDb = await open({
      filename: globalDbPath,
      driver: sqlite3.Database,
    });

    logger.log("Initializing global database");

    await this.globalDb.exec(CREATE_TABLE_KEYWORDS_USERS);

    logger.log("Global database initialized");
  }

  /**
   * Closes the database connection. Cleanup function.
   */
  async closeDb() {
    await this.db.close();
    await this.globalDb.close();
  }

  async getKeywords(username: string) {
    return (await this.globalDb.all<{ keyword: string }[]>(
      "SELECT keyword FROM user_keywords WHERE username = ?",
      [username],
    )).map((row) => row.keyword) ?? [];
  }

  async saveUsername(username: string, isAccountPrivate: boolean) {
    await this.globalDb.run(
      "INSERT OR REPLACE INTO users (username, is_account_private, created_at) VALUES (?, ?, ?)",
      [username, isAccountPrivate ? 1 : 0, new Date().getTime()],
    );
  }

  async saveKeywords(username: string, keywords: string[]) {
    logger.log("Caching keywords for", username);

    if ((await this.getKeywords(username)).length) {
      logger.log("Keywords already cached for", username);
      return;
    }

    const values = keywords.map(() => "(?, ?)").join(", ");
    const params = keywords.flatMap((keyword) => [username, keyword]);
    await this.saveUsername(username, false);
    await this.globalDb.run(
      `INSERT OR IGNORE INTO user_keywords (username, keyword) VALUES ${values}`,
      params,
    );
  }

  async saveWelcomeMessage(message: WelcomeMessage) {
    await this.db.run(
      "INSERT INTO welcome_messages (username, time) VALUES (?, ?)",
      [message.username, message.time],
    );
  }

  async getWelcomeMessage(username: string) {
    return await this.db.get<WelcomeMessage>(
      "SELECT time, username FROM welcome_messages WHERE username = ?",
      [username],
    );
  }

  async saveEvent(event: UserNotification) {
    await this.db.run(
      "INSERT OR REPLACE INTO events (event_type, id, time, username) VALUES (?, ?, ?, ?)",
      [
        event.story_type,
        event.pk,
        (event.args.timestamp * 1000).toFixed(0),
        event.args.profile_name,
      ],
    );
  }

  getEvents(time = 0) {
    return this.db.all<UserEvent[]>(
      "SELECT * FROM events WHERE time > ? ORDER BY time DESC",
      [time],
    );
  }

  /**
   * Retrieves only those events belonging to the "IC" group (ensured by checking the "followed" table).
   * Filters by the provided minimum timestamp and optional event types, separating out non-IC events.
   */
  getOnlyICEvents(
    time = 0,
    options: { event_type: NotificationType[] } = { event_type: [] },
  ) {
    const conditions = ["time > ?"];
    const params = [time];

    if (options.event_type.length > 0) {
      conditions.push(
        "event_type IN (?" + ",?".repeat(options.event_type.length - 1) + ")",
      );
      params.push(...options.event_type);
    }

    const query = `
      SELECT *
      FROM events
      WHERE ${conditions.join(" AND ")}
      AND EXISTS (SELECT username FROM followed WHERE username = events.username)
      ORDER BY time DESC
    `;

    return this.db.all<UserEvent[]>(query, params);
  }

  async saveStats(followers: number) {
    await this.db.run(
      "INSERT INTO stats (date, followers) VALUES (?, ?)",
      [new Date().getTime(), followers],
    );
  }

  async saveRuntimeStats(duration: number) {
    const lastRuntimeStats = await this.getLastRuntimeStats();

    if (lastRuntimeStats && isToday(new Date(lastRuntimeStats.day))) {
      duration += lastRuntimeStats.duration;
    }

    const date = new Date().toISOString().split("T")[0];
    await this.db.run(
      "INSERT OR REPLACE INTO runtime_stats (day, duration) VALUES (?, ?)",
      [date, duration.toFixed(2)],
    );
  }

  async getLastRuntimeStats() {
    return await this.db.get<RuntimeStats>(
      "SELECT * FROM runtime_stats ORDER BY day DESC LIMIT 1",
    );
  }

  async getOldestStats(upTo: number) {
    return await this.db.get<Stats>(
      "SELECT followers, date FROM stats WHERE date > ? ORDER BY date ASC LIMIT 1",
      [upTo],
    ) as Stats;
  }

  async getFollowedToday() {
    return await this.db.all<FollowedUser[]>(
      "SELECT * FROM followed WHERE time > ?",
      [
        getPrevMidnight(),
      ],
    );
  }

  async getFollowedCountToday() {
    const result = await this.db.all<{ "COUNT(*)": number }[]>(
      "SELECT COUNT(*) FROM followed WHERE time > ?",
      [
        getPrevMidnight(),
      ],
    );
    return result[0]["COUNT(*)"];
  }

  async getUnfollowedToday() {
    return await this.db.all<UnfollowedUser[]>(
      "SELECT * FROM unfollowed WHERE time > ?",
      [
        getPrevMidnight(),
      ],
    );
  }

  async getLikedPhotosToday() {
    return await this.db.all<LikedPhoto[]>(
      "SELECT * FROM liked_photos WHERE time > ?",
      [
        getPrevMidnight(),
      ],
    );
  }

  async getLikedStoriesToday() {
    return await this.db.all<LikedStory[]>(
      "SELECT * FROM liked_stories WHERE time > ?",
      [
        getPrevMidnight(),
      ],
    );
  }

  async getLikedCountToday() {
    const result = await this.db.all<{ "COUNT(*)": number }[]>(
      "SELECT COUNT(*) FROM liked_photos WHERE time > ?",
      [
        getPrevMidnight(),
      ],
    );
    return result[0]["COUNT(*)"];
  }

  async saveLastMailSentTime() {
    logger.log("Saving last mail metadata to database");

    await this.db.run(
      "INSERT OR REPLACE INTO metadata (name, value) VALUES (?, ?)",
      ["lastMailSent", new Date().getTime()],
    );
  }

  async getLastMailSentTime() {
    const result = await this.db.get<{ value: number | string | null }>(
      "SELECT value FROM metadata WHERE name = ?",
      ["lastMailSent"],
    );

    // @ts-ignore if it's a number it will pass still
    return result?.value ? parseInt(result.value, 10) : null;
  }

  async saveUserAgent(userAgent: string) {
    logger.log(`Saving user agent ${userAgent} to database`);
    assert(userAgent);

    await this.db.run(
      "INSERT INTO metadata (name, value) VALUES (?, ?)",
      ["userAgent", userAgent],
    );
  }

  async getSavedUserAgent() {
    return (await this.db.get<string>(
      "SELECT value FROM metadata WHERE name = ?",
      ["userAgent"],
    )) ?? null;
  }

  generateUserAgent(): string {
    logger.log("Generating user agent");
    return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    // TODO: Maybe improve generating?
  }

  async addLikedStory(story: LikedStory) {
    logger.log(`Adding liked story of ${story.username} to database`);

    await this.db.run(
      "INSERT INTO liked_stories (username, time) VALUES (?, ?)",
      [story.username, story.time],
    );
  }

  async addLikedPhoto(photo: LikedPhoto) {
    logger.log(`Adding liked photo ${photo.href} to database`);

    await this.db.run(
      "INSERT INTO liked_photos (username, href, time) VALUES (?, ?, ?)",
      [photo.username, photo.href, photo.time],
    );
  }

  async getPrevLikedPhotos() {
    return await this.db.all<LikedPhoto[]>("SELECT * FROM liked_photos");
  }

  async getLikedPhotosLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return (await this.getPrevLikedPhotos()).filter(
      (u) => now - u.time < timeUnit,
    );
  }

  async getTotalLikedPhotos() {
    return (await this.getPrevLikedPhotos()).length;
  }

  async getNumLikesThisTimeUnit(time: number) {
    return (await this.getLikedPhotosLastTimeUnit(time)).length;
  }

  async getPrevFollowedUsers() {
    return await this.db.all<FollowedUser[]>(
      "SELECT username FROM followed",
    );
  }

  async getTotalFollowedUsers() {
    return (await this.getPrevFollowedUsers()).length;
  }

  async getFollowedLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return (await this.getPrevFollowedUsers()).filter(
      (u) => now - u.time < timeUnit,
    );
  }

  async getPrevFollowedUser(username: string) {
    return await this.db.get<FollowedUser>(
      "SELECT * FROM followed WHERE username = ?",
      [username],
    );
  }

  async addPrevFollowedUser(user: FollowedUser) {
    logger.log(`Adding followed user ${user.username} to database`);
    await this.db.run(
      "INSERT INTO followed (username, time, failed) VALUES (?, ?, ?)",
      [user.username, user.time, user.failed],
    );
  }

  async getPrevUnfollowedUsers() {
    return await this.db.all<UnfollowedUser[]>("SELECT * FROM unfollowed");
  }

  async getTotalUnfollowedUsers() {
    const result = await this.db.all<{ "COUNT(*)": number }[]>(
      "SELECT COUNT(*) FROM unfollowed",
    );
    return result[0]["COUNT(*)"];
  }

  async getUnfollowedLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return (await this.getPrevUnfollowedUsers()).filter(
      (u) => now - u.time < timeUnit,
    );
  }

  async addPrevUnfollowedUser(user: UnfollowedUser) {
    logger.log(`Adding unfollowed user ${user.username} to database`);
    await this.db.run(
      "INSERT INTO unfollowed (username, time, no_action_taken) VALUES (?, ?, ?)",
      [user.username, user.time, user.no_action_taken],
    );
  }

  async getNumFollowedUsersThisTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    const followedUsers = await this.getPrevFollowedUsers();
    const unfollowedUsers = await this.getPrevUnfollowedUsers();
    return (
      followedUsers.filter((u) => now - u.time < timeUnit).length +
      unfollowedUsers.filter(
        (u) => !u.no_action_taken && now - u.time < timeUnit,
      ).length
    );
  }

  /**
   * Saves content analysis results to the database
   * @param data Analysis data to save
   */
  async saveContentAnalysis(data: {
    username: string;
    analysis: string;
    hashtags: string;
    timestamp: number;
  }) {
    logger.log(`Saving content analysis for ${data.username}`);

    await this.db.run(
      "INSERT INTO content_analysis (username, analysis, hashtags, timestamp) VALUES (?, ?, ?, ?)",
      [data.username, data.analysis, data.hashtags, data.timestamp],
    );
  }

  /**
   * Gets content analysis results for a user
   * @param username Username to get analysis for
   */
  async getContentAnalysis(username: string) {
    return await this.db.all(
      "SELECT * FROM content_analysis WHERE username = ? ORDER BY timestamp DESC",
      [username],
    );
  }
}
