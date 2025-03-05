import { assertEquals, assertRejects } from "@std/assert";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { WelcomeMessage } from "../types.ts";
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

  // ! Failed-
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

  await db.initNewDb("TestLikedStories");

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
});
