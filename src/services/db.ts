import { join } from "@std/path/join";
import sqlite3 from "npm:sqlite3";
import { FollowedUser, LikedPhoto, Stats, UnfollowedUser } from "../types.ts";
import { getPrevMidnight, logger } from "../utils.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { injectable } from "inversify";
import { assert } from "@std/assert";
// @ts-types="npm:@types/user-agents"
import UserAgent from "user-agents";

@injectable()
export class Database {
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
    this.db = new sqlite3.Database(dbPath, (err) => {
      if (err) {
        logger.error("Error connecting to database", err);
        throw new Error(err?.message ?? "Database connection error");
      }
    });
    logger.log("Initializing database");

    return new Promise<void>((resolve, reject) => {
      let finishedCount = 0;
      const totalFinished = 4;

      const queries = [
        {
          table: "followed",
          query:
            "CREATE TABLE IF NOT EXISTS followed (username TEXT PRIMARY KEY, time INTEGER, failed INTEGER)",
        },
        {
          table: "unfollowed",
          query:
            "CREATE TABLE IF NOT EXISTS unfollowed (username TEXT PRIMARY KEY, time INTEGER, no_action_taken INTEGER)",
        },
        {
          table: "liked_photos",
          query:
            "CREATE TABLE IF NOT EXISTS liked_photos (username TEXT, href TEXT PRIMARY KEY, time INTEGER)",
        },
        {
          table: "metadata",
          query:
            "CREATE TABLE IF NOT EXISTS metadata (name TEXT PRIMARY KEY, value TEXT)",
        },
        {
          table: "stats",
          query:
            "CREATE TABLE IF NOT EXISTS stats (date INTEGER PRIMARY KEY, followers INTEGER)",
        },
      ];

      queries.forEach((q) => {
        this.db.run(q.query, (_result: sqlite3.RunResult, err: Error) => {
          finishedCount++;
          if (err) {
            logger.error(`Error creating ${q.table} table`);
            logger.error(err);
            reject(err);
          } else {
            if (finishedCount === totalFinished) {
              resolve();
            }
          }
        });
      });
    });
  }

  saveStats(followers: number) {
    return new Promise<void>((resolve, reject) => {
      this.db.run(
        "INSERT INTO stats (date, followers) VALUES (?, ?)",
        [new Date().getTime(), followers],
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

  getOldestStats(upTo: number) {
    return new Promise<Stats>(
      (resolve, reject) => {
        this.db.get(
          "SELECT followers, date FROM stats WHERE date > ? ORDER BY date ASC LIMIT 1",
          [upTo],
          (err, row: Stats) => {
            if (err) {
              reject(err);
            } else {
              resolve(row);
            }
          },
        );
      },
    );
  }

  getFollowedToday() {
    return new Promise<FollowedUser[]>((resolve, reject) => {
      this.db.all("SELECT * FROM followed WHERE time > ?", [
        getPrevMidnight(),
      ], (err, rows: FollowedUser[]) => {
        if (err) {
          logger.error("Error getting followed users today", err);
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  getFollowedCountToday() {
    return new Promise<number>((resolve, reject) => {
      this.db.all("SELECT COUNT(*) FROM followed WHERE time > ?", [
        getPrevMidnight(),
      ], (err, rows: [{ "COUNT(*)": number }]) => {
        if (err) {
          logger.error("Error getting followed users today", err);
          reject(err);
        } else {
          resolve(rows[0]["COUNT(*)"]);
        }
      });
    });
  }

  getUnfollowedToday() {
    return new Promise<UnfollowedUser[]>((resolve, reject) => {
      this.db.all("SELECT * FROM unfollowed WHERE time > ?", [
        getPrevMidnight(),
      ], (err, rows: UnfollowedUser[]) => {
        if (err) {
          logger.error("Error getting unfollowed users today", err);
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  getLikedToday() {
    return new Promise<LikedPhoto[]>((resolve, reject) => {
      this.db.all("SELECT * FROM liked_photos WHERE time > ?", [
        getPrevMidnight(),
      ], (err, rows: LikedPhoto[]) => {
        if (err) {
          logger.error("Error getting liked photos today", err);
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  getLikedCountToday() {
    return new Promise<number>((resolve, reject) => {
      this.db.all("SELECT COUNT(*) FROM liked_photos WHERE time > ?", [
        getPrevMidnight(),
      ], (err, rows: [{ "COUNT(*)": number }]) => {
        if (err) {
          logger.error("Error getting liked photos today", err);
          reject(err);
        } else {
          resolve(rows[0]["COUNT(*)"]);
        }
      });
    });
  }

  saveLastMailSentTime() {
    logger.log("Saving last mail metadata to database");

    return new Promise<void>((resolve, reject) => {
      this.db.run(
        "INSERT INTO metadata (name, value) VALUES (?, ?)",
        ["lastMailSent", new Date().getTime()],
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

  getLastMailSentTime() {
    return new Promise<number | null>((resolve, reject) => {
      this.db.get(
        "SELECT value FROM metadata WHERE name = ?",
        ["lastMailSent"],
        (err, row: { value: number }) => {
          if (err) {
            reject(err);
          } else {
            resolve(row?.value ?? null);
          }
        },
      );
    });
  }

  saveUserAgent(userAgent: string) {
    logger.log(`Saving user agent ${userAgent} to database`);
    assert(userAgent);

    return new Promise<void>((resolve, reject) => {
      this.db.run(
        "INSERT INTO metadata (name, value) VALUES (?, ?)",
        ["userAgent", userAgent],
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

  getSavedUserAgent() {
    return new Promise<string | null>((resolve, reject) => {
      this.db.get(
        "SELECT value FROM metadata WHERE name = ?",
        ["userAgent"],
        (err, row: { value: string }) => {
          if (err) {
            reject(err);
          } else {
            resolve(row?.value ?? null);
          }
        },
      );
    });
  }

  generateUserAgent(): string {
    logger.log("Generating user agent");
    return new UserAgent({
      deviceCategory: "desktop",
      "platform": "Linux x86_64",
    }).toString();
  }

  addLikedPhoto(photo: LikedPhoto) {
    logger.log(`Adding liked photo ${photo.href} to database`);
    this.dailyLikedPhotos.push(photo.href);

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

  getPrevFollowedUsers() {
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
    return (await this.getPrevFollowedUsers()).filter(
      (u) => now - u.time < timeUnit,
    );
  }

  getPrevFollowedUser(username: string) {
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
    return (await this.getPrevUnfollowedUsers()).filter(
      (u) => now - u.time < timeUnit,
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
      unfollowedUsers.filter(
        (u) => !u.no_action_taken && now - u.time < timeUnit,
      ).length
    );
  }
}
