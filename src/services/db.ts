import fs from "fs-extra";
import { join } from "@std/path/join";
import lodash from "lodash";
import { APP_BASE_PATH } from "../const.ts";

export const db = async ({
  followedDbPath,
  unfollowedDbPath,
  likedPhotosDbPath,

  logger = console,
}) => {
  let prevFollowedUsers = {};
  let prevUnfollowedUsers = {};
  let prevLikedPhotos = [];

  async function trySaveDb() {
    logger.log("saving database: path", followedDbPath);
    try {
      await fs.outputFile(
        followedDbPath,
        JSON.stringify(Object.values(prevFollowedUsers))
      );
      await fs.outputFile(
        unfollowedDbPath,
        JSON.stringify(Object.values(prevUnfollowedUsers))
      );
      await fs.outputFile(likedPhotosDbPath, JSON.stringify(prevLikedPhotos));
    } catch (err) {
      logger.error(err);
      logger.error("Failed to save database");
    }
  }

  async function tryLoadDb() {
    try {
      prevFollowedUsers = lodash.keyBy(
        JSON.parse(await fs.readFile(followedDbPath)),
        "username"
      );
    } catch (err) {
      logger.warn("No followed database found");
    }
    try {
      prevUnfollowedUsers = lodash.keyBy(
        JSON.parse(await fs.readFile(unfollowedDbPath)),
        "username"
      );
    } catch (err) {
      logger.warn("No unfollowed database found");
    }
    try {
      prevLikedPhotos = JSON.parse(await fs.readFile(likedPhotosDbPath));
    } catch (err) {
      logger.warn("No likes database found");
    }
  }

  function getPrevLikedPhotos() {
    return prevLikedPhotos;
  }

  function getTotalLikedPhotos() {
    return getPrevLikedPhotos().length; // TODO performance
  }

  function getLikedPhotosLastTimeUnit(timeUnit: number) {
    const now = new Date().getTime();
    return getPrevLikedPhotos().filter((u) => now - u.time < timeUnit);
  }

  async function addLikedPhoto({ username, href, time }) {
    prevLikedPhotos.push({ username, href, time });
    await trySaveDb();
  }

  function getPrevFollowedUsers() {
    return Object.values(prevFollowedUsers);
  }

  function getTotalFollowedUsers() {
    return getPrevFollowedUsers().length; // TODO performance
  }

  function getFollowedLastTimeUnit(timeUnit) {
    const now = new Date().getTime();
    return getPrevFollowedUsers().filter((u) => now - u.time < timeUnit);
  }

  function getPrevFollowedUser(username) {
    return prevFollowedUsers[username];
  }

  async function addPrevFollowedUser(user) {
    prevFollowedUsers[user.username] = user;
    await trySaveDb();
  }

  function getPrevUnfollowedUsers() {
    return Object.values(prevUnfollowedUsers);
  }

  function getTotalUnfollowedUsers() {
    return getPrevUnfollowedUsers().length; // TODO performance
  }

  function getUnfollowedLastTimeUnit(timeUnit) {
    const now = new Date().getTime();
    return getPrevUnfollowedUsers().filter((u) => now - u.time < timeUnit);
  }

  async function addPrevUnfollowedUser(user) {
    prevUnfollowedUsers[user.username] = user;
    await trySaveDb();
  }

  await tryLoadDb();

  return {
    save: trySaveDb,
    addPrevFollowedUser,
    getPrevFollowedUser,
    addPrevUnfollowedUser,
    getPrevFollowedUsers,
    getFollowedLastTimeUnit,
    getPrevUnfollowedUsers,
    getUnfollowedLastTimeUnit,
    getPrevLikedPhotos,
    getLikedPhotosLastTimeUnit,
    addLikedPhoto,
    getTotalFollowedUsers,
    getTotalUnfollowedUsers,
    getTotalLikedPhotos,
  };
};

// Create a database where state will be loaded/saved to
export class Database {
  db: Awaited<ReturnType<typeof db>> | null = null;
  username: string;

  constructor(username: string) {
    this.username = username;
  }

  async init() {
    const basePath = join(APP_BASE_PATH, "data", this.username);
    this.db = await db({
      // Will store a list of all users that have been followed before, to prevent future re-following.
      followedDbPath: join(basePath, "/followed.json"),
      // Will store all unfollowed users here
      unfollowedDbPath: join(basePath, "/unfollowed.json"),
      // Will store all likes here
      likedPhotosDbPath: join(basePath, "/liked-photos.json"),
    });
    return this.db;
  }

  initCheck() {
    if (!this.db) {
      throw new Error("Database not initialized");
    }
  }

  getNumLikesThisTimeUnit(time: number) {
    this.initCheck();

    // @ts-ignore TODO find a way to type check this
    return this.db.getLikedPhotosLastTimeUnit(time).length;
  }
}
