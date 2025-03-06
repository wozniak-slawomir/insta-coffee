import { assertEquals, assertRejects } from "@std/assert";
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
  await db.initNewDb("TestWelcomeMessage");

  await t.step("Should save and return welcome message", async () => {
    const welcomeMessage: WelcomeMessage = {
      username: "testUser",
      time: 123,
    };

    await db.saveWelcomeMessage(welcomeMessage);
    const returnedMessage = await db.getWelcomeMessage(
      welcomeMessage.username,
    );

    assertEquals(returnedMessage, welcomeMessage);
  });

  await t.step(
    "Should return null for non-existent welcome message",
    async () => {
      const returnedMessage = await db.getWelcomeMessage("nonExistentUser");

      assertEquals(returnedMessage, undefined);
    },
  );

  // ! FAILED
  await t.step(
    "Should throw error when saving duplicate welcome message",
    async () => {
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
    },
  );

  await db.initNewDb("TestEvent");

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
      await db.initNewDb("TestEventEmpty");
      const returnedEvents = await db.getEvents();

      assertEquals(returnedEvents.length, 0);
    },
  );

  await db.initNewDb("TestStats");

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

  await db.initNewDb("TestMetadata");

  await t.step("Should save and return last mail sent time", async () => {
    await db.saveLastMailSentTime();
    const lastMailSentTime = await db.getLastMailSentTime();

    assertEquals(typeof lastMailSentTime, "number");
  });

  // ! FAILED
  await t.step("Should return the same time as date", async () => {
    const date = new Date();
    await db.saveLastMailSentTime();
    const lastMailSentTime = await db.getLastMailSentTime();

    assertEquals(lastMailSentTime, date.getTime());
  });

  await db.initNewDb("TestFollowed");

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

  await db.initNewDb("TestLikedStories");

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

  await db.initNewDb("TestLikedPhotos");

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

  await db.initNewDb("TestUnfollowed");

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
