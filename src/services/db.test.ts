import { afterEach, beforeEach, describe, it } from "jsr:@std/testing/bdd";
import { assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path/join";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import {
  FollowedUser,
  LikedPhoto,
  LikedStory,
  UnfollowedUser,
  WelcomeMessage,
} from "../types.ts";
import { Database } from "./db.ts";
import { myContainer } from "../inversify.config.ts";
import { TYPES } from "../symbols.ts";
import { setEnvForTests } from "../utils.ts";

await setEnvForTests();

const dbService = myContainer.get<Database>(TYPES.Database);

describe("Database integration tests", () => {
  beforeEach(async () => {
    await dbService.initNewDb("test");
  });

  afterEach(async () => {
    await dbService.db.close();
    fs.removeSync(
      join(Deno.env.get("APP_BASE_PATH") as string, "data", `test`),
    );
    fs.removeSync(
      join(Deno.env.get("APP_BASE_PATH") as string, "data", "global.db")
    )
  });

  it("Should initialize a new database", () => {
    assertEquals(fs.existsSync(join(Deno.env.get("APP_BASE_PATH") as string, "data", "global.db")), true);
    assertEquals(fs.existsSync(join(Deno.env.get("APP_BASE_PATH") as string, "data", "test")), true);
  });

  it("Should save and return welcome message", async () => {
    const welcomeMessage: WelcomeMessage = {
      username: "testUser",
      time: new Date().getTime(),
    };

    await dbService.saveWelcomeMessage(welcomeMessage);
    const returnedMessage = await dbService.getWelcomeMessage(
      welcomeMessage.username,
    );

    assertEquals(returnedMessage, welcomeMessage);
  });

  it("Should return undefined for non-existent welcome message", async () => {
    const returnedMessage = await dbService.getWelcomeMessage(
      "nonExistentUser",
    );

    assertEquals(returnedMessage, undefined);
  });

  it("Should throw error when saving duplicate welcome message", async () => {
    const welcomeMessage: WelcomeMessage = {
      username: "testUser2",
      time: 123,
    };

    await dbService.saveWelcomeMessage(welcomeMessage);
    await assertRejects(
      async () => {
        await dbService.saveWelcomeMessage(welcomeMessage);
      },
      Error,
      "SQLITE_CONSTRAINT: UNIQUE constraint failed: welcome_messages.username",
    );
  });

  it("Should save and return event", async () => {
    const event: any = {
      story_type: 101, // followed
      pk: "event1",
      args: {
        timestamp: 1234567890,
        profile_name: "testUser",
      },
    };

    await dbService.saveEvent(event);
    const returnedEvents = await dbService.getEvents();

    assertEquals(returnedEvents.length, 1);
    assertEquals(returnedEvents[0].id, event.pk);
  });

  it("Should return empty array for non-existent IC events", async () => {
    const returnedEvents = await dbService.getOnlyICEvents(0, {
      event_type: [101],
    });

    assertEquals(returnedEvents.length, 0);
  });

  it("Should return ONLY IC events", async () => {
    const followed: FollowedUser = {
      username: "followedUser",
      time: new Date().getTime(),
      failed: 0,
    };

    const event1: any = {
      story_type: 12,
      pk: "event1",
      args: {
        timestamp: 1234567890,
        profile_name: "followedUser",
      },
    };

    const event2: any = {
      story_type: 101,
      pk: "event2",
      args: {
        timestamp: 1234567890,
        profile_name: "notFollowedUser",
      },
    };

    await dbService.addPrevFollowedUser(followed);
    await dbService.saveEvent(event1);
    await dbService.saveEvent(event2);

    const returnedEvents = await dbService.getEvents();
    const returnedICEvents = await dbService.getOnlyICEvents();

    assertEquals(returnedICEvents.length, 1);
    assertEquals(returnedEvents.length, 2);
  });

  it("Should return IC events with time filter", async () => {
    const followed: FollowedUser = {
      username: "testUser",
      time: 1,
      failed: 0,
    };

    const event1: any = {
      story_type: 12,
      pk: "event1",
      args: {
        timestamp: 1,
        profile_name: "testUser",
      },
    };

    const event2: any = {
      story_type: 101,
      pk: "event2",
      args: {
        timestamp: 100,
        profile_name: "testUser",
      },
    };

    await dbService.addPrevFollowedUser(followed);
    await dbService.saveEvent(event1);
    await dbService.saveEvent(event2);

    const returnedEvents = await dbService.getOnlyICEvents();
    const returnedEventsWithFilter = await dbService.getOnlyICEvents(50000);

    assertEquals(returnedEvents.length, 2);
    assertEquals(returnedEventsWithFilter.length, 1);
  });

  it("Should return IC events with event type filter", async () => {
    const followed: FollowedUser = {
      username: "testUser",
      time: 1,
      failed: 0,
    };

    const event1: any = {
      story_type: 12,
      pk: "event1",
      args: {
        timestamp: 1,
        profile_name: "testUser",
      },
    };

    const event2: any = {
      story_type: 101,
      pk: "event2",
      args: {
        timestamp: 100,
        profile_name: "testUser",
      },
    };

    await dbService.addPrevFollowedUser(followed);
    await dbService.saveEvent(event1);
    await dbService.saveEvent(event2);

    const returnedEvents = await dbService.getOnlyICEvents(0, {
      event_type: [12],
    });

    assertEquals(returnedEvents.length, 1);
    assertEquals(returnedEvents[0].id, event1.pk);
  });

  it("Should return empty array for non-existent events", async () => {
    const returnedEvents = await dbService.getEvents();

    assertEquals(returnedEvents.length, 0);
  });

  it("Should return the oldest stat", async () => {
    const firstStat = 100;
    const timeoutId = setTimeout(() => {
      console.log("timeout");
    }, 2000);
    clearTimeout(timeoutId);
    const secondStat = 200;

    await dbService.saveStats(firstStat);
    await dbService.saveStats(secondStat);

    const oldestStat = await dbService.getOldestStats(1);
    const allStats = await dbService.getOldestStats(2);

    assertEquals(oldestStat.followers, firstStat);
    assertEquals(allStats.followers, firstStat);
  });

  it("Should save and return stats", async () => {
    const followers = 100;
    await dbService.saveStats(followers);
    const stats = await dbService.getOldestStats(0);

    assertEquals(stats.followers, followers);
  });

  it("Should save and return runtime stats", async () => {
    const duration = 3600;
    await dbService.saveRuntimeStats(duration);
    const runtimeStats = await dbService.getLastRuntimeStats();

    assertEquals(runtimeStats?.duration, duration);
  });

  it("Should save and return user agent", async () => {
    const userAgent = "Mozilla/5.0 (X11; Linux x86_64)";
    await dbService.saveUserAgent(userAgent);
    const savedUserAgent = await dbService.getSavedUserAgent();

    assertEquals(savedUserAgent?.value, userAgent);
  });

  it("Should save and return last mail sent time", async () => {
    await dbService.saveLastMailSentTime();
    const lastMailSentTime = await dbService.getLastMailSentTime();

    assertEquals(typeof lastMailSentTime, "number");
  });

  it("Should return the same time as date", async () => {
    const time = new Date().getTime();
    await dbService.saveLastMailSentTime();
    const lastMailSentTime = await dbService.getLastMailSentTime();

    const difference = (lastMailSentTime ?? 0) - time;

    assertEquals(difference < 5, true);
  });

  it("Should return empty array for non-existent followed", async () => {
    const followed = await dbService.getFollowedToday();

    assertEquals(followed.length, 0);
  });

  it("Should save and return followed", async () => {
    const time = new Date().getTime();
    const followed: FollowedUser = {
      username: "testUser",
      time,
      failed: 0,
    };

    await dbService.addPrevFollowedUser(followed);
    const followedUsers = await dbService.getFollowedToday();

    assertEquals(followedUsers.length, 1);
    assertEquals(followedUsers[0], followed);
  });

  it("Should return empty array for non-existent liked stories", async () => {
    const likedStories = await dbService.getLikedStoriesToday();

    assertEquals(likedStories.length, 0);
  });

  it("Should save and return liked story", async () => {
    const time = new Date().getTime();
    const likedStory: LikedStory = {
      username: "testUser",
      time,
    };

    await dbService.addLikedStory(likedStory);
    const likedStories = await dbService.getLikedStoriesToday();

    assertEquals(likedStories.length, 1);
    assertEquals(likedStories[0].username, likedStory.username);
  });

  it("Should return empty array for non-existent liked photos", async () => {
    const likedPhotos = await dbService.getTotalLikedPhotos();

    assertEquals(likedPhotos, 0);
  });

  it("Should save and return liked photo", async () => {
    const time = new Date().getTime();
    const likedPhoto: LikedPhoto = {
      username: "testUser",
      href: "http://example.com/photo",
      time,
    };

    await dbService.addLikedPhoto(likedPhoto);
    const likedPhotos = await dbService.getLikedPhotosToday();

    assertEquals(likedPhotos.length, 1);
    assertEquals(likedPhotos[0].href, likedPhoto.href);
  });

  it("Should return the length of liked photos in the db", async () => {
    const likedPhotos = await dbService.getTotalLikedPhotos();

    assertEquals(likedPhotos, 0);
  });

  it("Should return ONLY the liked photo today, not all of them", async () => {
    const likedPhotoPast: LikedPhoto = {
      username: "likedPhotoPast",
      href: "http://example.com/photoPast",
      time: 12345,
    };

    const likedPhotoToday: LikedPhoto = {
      username: "likedPhotoToday",
      href: "http://example.com/photoToday",
      time: new Date().getTime(),
    };

    await dbService.addLikedPhoto(likedPhotoPast);
    await dbService.addLikedPhoto(likedPhotoToday);
    const likedPhotos = await dbService.getLikedPhotosToday();

    assertEquals(likedPhotos.length, 1);
  });

  it("Should return empty array for non-existent unfollowed", async () => {
    const unfollowed = await dbService.getUnfollowedToday();

    assertEquals(unfollowed.length, 0);
  });

  it("Should save and return unfollowed", async () => {
    const time = new Date().getTime();
    const unfollowed: UnfollowedUser = {
      username: "testUser",
      time,
      no_action_taken: 0,
    };

    await dbService.addPrevUnfollowedUser(unfollowed);
    const unfollowedUsers = await dbService.getUnfollowedToday();

    assertEquals(unfollowedUsers.length, 1);
    assertEquals(unfollowedUsers[0], unfollowed);
  });

  it("Database: saveKeywords and getKeywords", async () => {
    await dbService.saveKeywords("testUser", ["keyword1", "keyword2"]);

    const keywords = await dbService.getKeywords("testUser");
    assertEquals(keywords, ["keyword1", "keyword2"]);
  });

  it("Should save a non-private username to the global database", async () => {
    const username = "testNonPrivateUser";
    const isAccountPrivate = false;
    
    await dbService.saveUsername(username, isAccountPrivate);
    
    // Verify the user was saved
    const result = await dbService.globalDb.get(
      "SELECT username, is_account_private FROM users WHERE username = ?",
      [username]
    );
    
    assertEquals(result.username, username);
    assertEquals(result.is_account_private, 0);
  });

  it("Should save a private username to the global database", async () => {
    const username = "testPrivateUser";
    const isAccountPrivate = true;
    
    await dbService.saveUsername(username, isAccountPrivate);
    
    // Verify the user was saved
    const result = await dbService.globalDb.get(
      "SELECT username, is_account_private FROM users WHERE username = ?",
      [username]
    );
    
    assertEquals(result.username, username);
    assertEquals(result.is_account_private, 1);
  });

  it("Should update an existing username's private status", async () => {
    const username = "testUpdateUser";
    
    // First save as non-private
    await dbService.saveUsername(username, false);
    
    // Then update to private
    await dbService.saveUsername(username, true);
    
    // Verify the user was updated
    const result = await dbService.globalDb.get(
      "SELECT username, is_account_private FROM users WHERE username = ?",
      [username]
    );
    
    assertEquals(result.username, username);
    assertEquals(result.is_account_private, 1);
  });

  it("Should create timestamp when saving a username", async () => {
    const username = "testTimestampUser";
    const now = new Date().getTime();
    
    await dbService.saveUsername(username, false);
    
    // Verify the timestamp was created
    const result = await dbService.globalDb.get(
      "SELECT created_at FROM users WHERE username = ?",
      [username]
    );
    
    // Timestamp should be roughly now (within a second)
    const diff = Math.abs(result.created_at - now);
    assertEquals(diff < 1000, true);
  });
});
