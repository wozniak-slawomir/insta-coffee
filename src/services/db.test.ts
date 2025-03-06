import { assertEquals, assertRejects } from "@std/assert";
import { afterEach, beforeEach } from "node:test";
import { join } from "@std/path/join";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import {
  FollowedUser,
  LikedPhoto,
  UnfollowedUser,
  WelcomeMessage,
} from "../types.ts";
import { Database } from "./db.ts";
import { myContainer } from "../inversify.config.ts";
import { TYPES } from "../symbols.ts";

const db = myContainer.get<Database>(TYPES.Database);

Deno.test("Database integration tests", async (t) => {
  // const appBasePath = Deno.env.get("APP_BASE_PATH") as string;
  // const testDbPath = join(appBasePath, "data", "test");
  // Deno.env.set("APP_BASE_PATH", testDbPath);

  Deno.env.set(
    "APP_BASE_PATH",
    "C:\Users\mkond\Desktop\Projects\instagramBot\instagram-bot\data\test" as string,
  );
  const testDbPath = Deno.env.get("APP_BASE_PATH") as string;

  // Clean up the test database
  // Deno doesnt support hooks like afterEach or beforeEach so we have to do it manually
  fs.remove(testDbPath, (err) => {
    if (err) return console.error(err);
    console.log("success!");
  });

  // ! FAILED - There is
  await t.step("Should save and return welcome message", async () => {
    try {
      await db.initNewDb("test");
      const welcomeMessage: WelcomeMessage = {
        username: "testUser",
        time: new Date().getTime(),
      };

      await db.saveWelcomeMessage(welcomeMessage);
      const returnedMessage = await db.getWelcomeMessage(
        welcomeMessage.username,
      );

      console.log(Deno.env.get("APP_BASE_PATH") as string);

      assertEquals(returnedMessage?.username, welcomeMessage.username);
      assertEquals(returnedMessage?.time, welcomeMessage.time);
    } finally {
      fs.remove(Deno.env.get("APP_BASE_PATH") as string, (err) => {
        if (err) return console.error(err);
        console.log("success!");
      });
    }
  });

  await t.step(
    "Should return null for non-existent welcome message",
    async () => {
      await db.initNewDb("welcomeMessage");
      const returnedMessage = await db.getWelcomeMessage("nonExistentUser");

      assertEquals(returnedMessage, undefined);
      fs.removeSync(testDbPath);
    },
  );

  // ! FAILED - The problem is with assertRejects, the db functions works as expected
  await t.step(
    "Should throw error when saving duplicate welcome message",
    async () => {
      await db.initNewDb("welcomeMessage");
      const welcomeMessage: WelcomeMessage = {
        username: "testUser",
        time: 123,
      };

      await db.saveWelcomeMessage(welcomeMessage);
      await assertRejects(
        async () => {
          await db.saveWelcomeMessage(welcomeMessage);
        },
        Error,
        "SQLITE_CONSTRAINT: UNIQUE constraint failed: welcome_messages.username",
      );
      fs.removeSync(testDbPath);
    },
  );

  await t.step("Should save and return event", async () => {
    const event: any = {
      story_type: 101, // followed
      pk: "event1",
      args: {
        timestamp: 1234567890,
        profile_name: "testUser",
      },
    };

    await db.saveEvent(event);
    const returnedEvents = await db.getEvents();

    assertEquals(returnedEvents.length, 1);
    assertEquals(returnedEvents[0].id, event.pk);
  });

  await t.step(
    "Should return empty array for non-existent events",
    async () => {
      const returnedEvents = await db.getEvents();

      assertEquals(returnedEvents.length, 0);
    },
  );

  await t.step("Should return the oldest stat", async () => {
    const fitstStat = 100;
    const secondStat = 200;

    await db.saveStats(fitstStat);
    await db.saveStats(secondStat);
    // ! if this doesnt work check the date
    const oldestStats = await db.getOldestStats(1);
  });

  await t.step("Should save and return stats", async () => {
    const followers = 100;
    await db.saveStats(followers);
    const stats = await db.getOldestStats(0);

    assertEquals(stats.followers, followers);
  });

  await t.step("Should save and return runtime stats", async () => {
    const duration = 3600;
    await db.saveRuntimeStats(duration);
    const runtimeStats = await db.getLastRuntimeStats();

    assertEquals(runtimeStats?.duration, duration);
  });

  // ! Failed, idk why, the first value is of type string and the second is a string declared in an object
  // -   {
  // -     value: "Mozilla/5.0 (X11; Linux x86_64)",
  // -   }
  // +   "Mozilla/5.0 (X11; Linux x86_64)"
  await t.step("Should save and return user agent", async () => {
    const userAgent = "Mozilla/5.0 (X11; Linux x86_64)";
    await db.saveUserAgent(userAgent);
    const savedUserAgent = await db.getSavedUserAgent();

    assertEquals(savedUserAgent, userAgent);
  });

  await t.step("Should save and return last mail sent time", async () => {
    await db.saveLastMailSentTime();
    const lastMailSentTime = await db.getLastMailSentTime();

    assertEquals(typeof lastMailSentTime, "number");
  });

  await t.step("Should return the same time as date", async () => {
    const time = new Date().getTime();
    await db.saveLastMailSentTime();
    const lastMailSentTime = await db.getLastMailSentTime();

    const difference = (lastMailSentTime ?? 0) - time;

    assertEquals(difference < 5, true);
  });

  await t.step(
    "Should return empty array for non-existent followed",
    async () => {
      const followed = await db.getFollowedToday();

      assertEquals(followed.length, 0);
    },
  );

  // ! FAILED
  await t.step("Should save and return followed", async () => {
    const followed: FollowedUser = {
      username: "testUser",
      time: 1234567890,
      failed: 0,
    };

    await db.addPrevFollowedUser(followed);
    const followedUsers = await db.getFollowedToday();

    assertEquals(followedUsers.length, 1);
    assertEquals(followedUsers[0], followed);
  });

  await t.step(
    "Should return empty array for non-existent liked stories",
    async () => {
      const likedStories = await db.getLikedStoriesToday();

      assertEquals(likedStories.length, 0);
    },
  );

  // ! FAILED
  await t.step("Should save and return liked story", async () => {
    const likedStory = {
      username: "testUser",
      time: 1234567890,
    };

    await db.addLikedStory(likedStory);
    const likedStories = await db.getLikedStoriesToday();

    assertEquals(likedStories.length, 1);
    assertEquals(likedStories[0].username, likedStory.username);
  });

  await t.step(
    "Should return empty array for non-existent liked photos",
    async () => {
      const likedPhotos = await db.getTotalLikedPhotos();

      assertEquals(likedPhotos, 0);
    },
  );

  // ! FAILED
  await t.step("Should save and return liked photo", async () => {
    const likedPhoto = {
      username: "testUser",
      href: "http://example.com/photo",
      time: 1234567890,
    };

    await db.addLikedPhoto(likedPhoto);
    const likedPhotos = await db.getLikedPhotosToday();

    assertEquals(likedPhotos.length, 1);
    assertEquals(likedPhotos[0].href, likedPhoto.href);
  });

  await t.step(
    "Should return the length of liked photos in the db",
    async () => {
      const likedPhotos = await db.getTotalLikedPhotos();

      assertEquals(likedPhotos, 1);
    },
  );

  // ! FAILED
  await t.step(
    "Should return ONLY the liked photo today, not all of them",
    async () => {
      const likedPhotoPast: LikedPhoto = {
        username: "testUser",
        href: "http://example.com/photo",
        time: 12345,
      };

      const likedPhotoToday: LikedPhoto = {
        username: "testUser",
        href: "http://example.com/photo",
        time: new Date().getTime(),
      };

      await db.addLikedPhoto(likedPhotoPast);
      await db.addLikedPhoto(likedPhotoToday);
      const likedPhotos = await db.getLikedPhotosToday();

      assertEquals(likedPhotos.length, 1);
    },
  );

  await t.step(
    "Should return empty array for non-existent unfollowed",
    async () => {
      const unfollowed = await db.getUnfollowedToday();

      assertEquals(unfollowed.length, 0);
    },
  );

  // ! FAILED
  await t.step("Should save and return unfollowed", async () => {
    const unfollowed: UnfollowedUser = {
      username: "testUser",
      time: 1234567890,
      no_action_taken: 0,
    };

    await db.addPrevUnfollowedUser(unfollowed);
    const unfollowedUsers = await db.getUnfollowedToday();

    assertEquals(unfollowedUsers.length, 1);
    assertEquals(unfollowedUsers[0], unfollowed);
  });
});
