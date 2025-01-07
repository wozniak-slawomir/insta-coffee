import { join } from "@std/path/join";
import { APP_BASE_PATH } from "../const.ts";
import Database from "better-sqlite3";
import { FollowedUser, LikedPhoto, UnfollowedUser } from "../types.ts";
import { logger } from "../utils.ts";
import fs from "fs-extra";
import { injectable } from "inversify";
import { assert } from "@std/assert";
import UserAgent from "user-agents";

@injectable()
export class DatabaseService {
  db!: Database;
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
    try {
      this.db = new Database();
      this.db.open(dbPath);
    } catch (err: any) {
      logger.error("Error connecting to database", err);
      throw new Error(err?.message ?? "Database connection error");
    }
    logger.log("Initializing database");

    return new Promise<void>((resolve, reject) => {
      let finishedCount = 0;
      this.db.run(
        "CREATE TABLE IF NOT EXISTS followed (username TEXT PRIMARY KEY, time INTEGER, failed INTEGER)",
        (_result: sqlite3.RunResult, err: Error) => {
          finishedCount++;
          if (err) {
            logger.error("Error creating followed table");
            logger.error(err);
            reject(err);
          } else {
            if (finishedCount === 3) {
              resolve();
            }
          }
        },
      );
      this.db.run(
        "CREATE TABLE IF NOT EXISTS unfollowed (username TEXT PRIMARY KEY, time INTEGER, no_action_taken INTEGER)",
        (_result: sqlite3.RunResult, err: Error) => {
          finishedCount++;
          if (err) {
            logger.error("Error creating unfollowed table");
            logger.error(err);
            reject(err);
          } else {
            if (finishedCount === 3) {
              resolve();
            }
          }
        },
      );
      this.db.run(
        "CREATE TABLE IF NOT EXISTS liked_photos (username TEXT, href TEXT PRIMARY KEY, time INTEGER)",
        (_result: sqlite3.RunResult, err: Error) => {
          finishedCount++;
          if (err) {
            logger.error("Error creating liked_photos table");
            logger.error(err);
            reject(err);
          } else {
            if (finishedCount === 3) {
              resolve();
            }
          }
        },
      );
    });
  }

  addLikedPhoto(photo: LikedPhoto) {
    logger.log(`Adding liked photo ${photo.href} to database`);
    return new Promise<void>((resolve, reject) => {
      this.db.run(
        "INSERT INTO liked_photos (username, href, time) VALUES (?, ?, ?)",
        [photo.username, photo.href, photo.time],
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        },
      );
    });
  }

  getPrevLikedPhotos() {
    return new Promise<LikedPhoto[]>((resolve, reject) => {
      this.db.all("SELECT * FROM liked_photos", (err, rows: LikedPhoto[]) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getLikedPhotosLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return (await this.getPrevLikedPhotos()).filter((u) =>
      now - u.time < timeUnit
    );
  }

  async getTotalLikedPhotos() {
    return (await this.getPrevLikedPhotos()).length;
  }

  async getNumLikesThisTimeUnit(time: number) {
    return (await this.getLikedPhotosLastTimeUnit(time)).length;
  }

  async getPrevFollowedUsers() {
    return new Promise<FollowedUser[]>((resolve, reject) => {
      this.db.all(
        "SELECT username FROM followed",
        (err, rows: FollowedUser[]) => {
          if (err) {
            reject(err);
          } else {
            resolve(rows);
          }
        },
      );
    });
  }

  async getTotalFollowedUsers() {
    return (await this.getPrevFollowedUsers()).length;
  }

  async getFollowedLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return (await this.getPrevFollowedUsers()).filter((u) =>
      now - u.time < timeUnit
    );
  }

  async getPrevFollowedUser(username: string) {
    return new Promise<FollowedUser>((resolve, reject) => {
      this.db.get(
        "SELECT * FROM followed WHERE username = ?",
        [username],
        (err, row: FollowedUser) => {
          if (err) {
            reject(err);
          } else {
            resolve(row);
          }
        },
      );
    });
  }

  addPrevFollowedUser(user: FollowedUser) {
    logger.log(`Adding followed user ${user.username} to database`);
    return new Promise<void>((resolve, reject) => {
      this.db.run(
        "INSERT INTO followed (username, time, failed) VALUES (?, ?, ?)",
        [user.username, user.time, user.failed],
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        },
      );
    });
  }

  getPrevUnfollowedUsers() {
    return new Promise<UnfollowedUser[]>((resolve, reject) => {
      this.db.all("SELECT * FROM unfollowed", (err, rows: UnfollowedUser[]) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  getTotalUnfollowedUsers() {
    return new Promise<number>((resolve, reject) => {
      this.db.all("SELECT COUNT(*) FROM unfollowed", (err, rows: number) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getUnfollowedLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return (await this.getPrevUnfollowedUsers()).filter((u) =>
      now - u.time < timeUnit
    );
  }

  addPrevUnfollowedUser(user: UnfollowedUser) {
    logger.log(`Adding unfollowed user ${user.username} to database`);
    return new Promise<void>((resolve, reject) => {
      this.db.run(
        "INSERT INTO unfollowed (username, time, no_action_taken) VALUES (?, ?, ?)",
        [user.username, user.time, user.no_action_taken],
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        },
      );
    });
  }

  async getNumFollowedUsersThisTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    const followedUsers = await this.getPrevFollowedUsers();
    const unfollowedUsers = await this.getPrevUnfollowedUsers();
    return (
      followedUsers.filter((u) => now - u.time < timeUnit).length +
      unfollowedUsers.filter((u) =>
        !u.no_action_taken && now - u.time < timeUnit
      ).length
    );
  }
}
