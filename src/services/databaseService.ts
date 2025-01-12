import { join } from "@std/path/join";
// @ts-types="npm:@types/better-sqlite3"
import sqlite3 from "better-sqlite3";
import { FollowedUser, LikedPhoto, UnfollowedUser } from "../types.ts";
import { logger } from "../utils.ts";
import fs from "fs-extra";
import { injectable } from "inversify";
import { assert } from "@std/assert";
import UserAgent from "user-agents";

@injectable()
export class DatabaseService {
  db!: sqlite3.Database;
  username!: string;
  dailyLikedPhotos: string[] = [];

  initNewDb(username: string) {
    this.username = username;
    this.dailyLikedPhotos = [];

    const dbDir = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      this.username,
    );
    const dbPath = join(dbDir, "database.db");
    fs.ensureDirSync(dbDir);

    this.db = new sqlite3(dbPath);

    logger.log("Initializing database");

    this.db.exec(`
        CREATE TABLE IF NOT EXISTS followed (
          username TEXT PRIMARY KEY,
          time INTEGER,
          failed INTEGER
        );
      `);
    this.db.exec(`
        CREATE TABLE IF NOT EXISTS unfollowed (
          username TEXT PRIMARY KEY,
          time INTEGER,
          no_action_taken INTEGER
        );
      `);
    this.db.exec(`
        CREATE TABLE IF NOT EXISTS some_other_table (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          data TEXT
        );
      `);
    logger.log("Database initialized successfully");
  }

  saveUserAgent(userAgent: string) {
    logger.log(`Saving user agent ${userAgent} to database`);
    assert(userAgent);

    return this.db.prepare<{ name: string; value: string }>(
      "INSERT INTO metadata (name, value) VALUES (@name, @value)",
    ).run({ name: "userAgent", value: userAgent });
  }

  getSavedUserAgent() {
    return this.db.get<string | null>(
      "SELECT value FROM metadata WHERE name = ?",
      ["userAgent"],
    );
  }

  generateUserAgent(): string {
    logger.log("Generating user agent");
    return new UserAgent({ deviceCategory: "desktop" }).toString();
  }

  addLikedPhoto(photo: LikedPhoto) {
    logger.log(`Adding liked photo ${photo.href} to database`);
    return this.db.run<void>(
      "INSERT INTO liked_photos (username, href, time) VALUES (?, ?, ?)",
      [
        photo.username,
        photo.href,
        photo.time,
      ],
    );
  }

  getPrevLikedPhotos() {
    return this.db.all<LikedPhoto[]>("SELECT * FROM liked_photos");
  }

  getLikedPhotosLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return this.getPrevLikedPhotos().filter((u: LikedPhoto) =>
      now - u.time < timeUnit
    );
  }

  getTotalLikedPhotos() {
    return this.getPrevLikedPhotos().length;
  }

  getNumLikesThisTimeUnit(time: number) {
    return this.getLikedPhotosLastTimeUnit(time).length;
  }

  getPrevFollowedUsers() {
    return this.db.all<FollowedUser[]>("SELECT username FROM followed");
  }

  getTotalFollowedUsers() {
    return this.getPrevFollowedUsers().length;
  }

  getFollowedLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return this.getPrevFollowedUsers().filter((u: FollowedUser) =>
      now - u.time < timeUnit
    );
  }

  getPrevFollowedUser(username: string) {
    return this.db.prepare("SELECT * FROM followed WHERE username = ?").get(
      username,
    );
  }

  addPrevFollowedUser(user: FollowedUser) {
    logger.log(`Adding followed user ${user.username} to database`);
    return this.db
      .run<void>(
        "INSERT INTO followed (username, time, failed) VALUES (?, ?, ?)",
      )
      .get([user.username, user.time, user.failed]);
  }

  getPrevUnfollowedUsers() {
    return this.db.all<UnfollowedUser>("SELECT * FROM unfollowed");
  }

  getTotalUnfollowedUsers() {
    return this.db.all<UnfollowedUser[]>("SELECT COUNT(*) FROM unfollowed");
  }

  getUnfollowedLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return this.getPrevUnfollowedUsers().filter((u: FollowedUser) =>
      now - u.time < timeUnit
    );
  }

  addPrevUnfollowedUser(user: UnfollowedUser) {
    logger.log(`Adding unfollowed user ${user.username} to database`);
    return this.db.run(
      "INSERT INTO unfollowed (username, time, no_action_taken) VALUES (?, ?, ?)",
      [
        user.username,
        user.time,
        user.no_action_taken,
      ],
    );
  }

  getNumFollowedUsersThisTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    const followedUsers = this.getPrevFollowedUsers();
    const unfollowedUsers = this.getPrevUnfollowedUsers();
    return (
      followedUsers.filter((u: FollowedUser) => now - u.time < timeUnit)
        .length +
      unfollowedUsers.filter((u: UnfollowedUser) =>
        !u.no_action_taken && now - u.time < timeUnit
      ).length
    );
  }
}
