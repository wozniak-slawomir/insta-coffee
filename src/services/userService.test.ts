import { afterEach, beforeEach, describe, it } from "jsr:@std/testing/bdd";
import { restore, spy } from "@std/testing/mock";
import { assertEquals, assertRejects } from "@std/assert";
import { UserService } from "./userService.ts";
import { myContainer } from "../inversify.config.ts";
import { TYPES } from "../symbols.ts";
import { PageService } from "./pageService.ts";
import { Database } from "./db.ts";
import { join } from "@std/path/join";
import { sleep, logger } from "../utils.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import type { OptionsRepository } from "./optionsRepository.ts";
import { InstaCoffeeOptions, UserData, WelcomeMessage } from "../types.ts";

describe("UserService integration tests", () => {
  let userService: UserService;
  let pageService: PageService;
  let db: Database;
  let optionsRepository: OptionsRepository;

  beforeEach(async () => {
    db = myContainer.get<Database>(TYPES.Database);
    await db.initNewDb("testUser");
    pageService = myContainer.get<PageService>(TYPES.PageService);
    await pageService.initPageService("testUser");
    userService = myContainer.get<UserService>(TYPES.UserService);
    optionsRepository = myContainer.get<OptionsRepository>(
      TYPES.OptionsRepository
    );
    await pageService.gotoUrl("https://chckr.co/");
  });

  afterEach(async () => {
    const userDataPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser"
    );
    const logsPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "logs",
      `${new Date().getFullYear()}-${
        new Date().getMonth() + 1
      }-${new Date().getDate()}.log`
    );
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    await fs.remove(userDataPath);
    await pageService.browser.close();
    await sleep(1000);
    await fs.remove(logsPath);
    await fs.remove(configPath);
    restore();
  });

  it("should remove user sensitive data from config file", async () => {
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    const testUsers = [
      {
        username: "testUser",
        password: "secretPassword",
        maxFollowsPerDay: 10,
        maxFollowsPerHour: 5,
      },
    ];

    await fs.outputFile(configPath, JSON.stringify(testUsers, null, 2));

    optionsRepository.setOptions(testUsers[0] as unknown as InstaCoffeeOptions);

    await userService.removeUserSensitiveData();

    const updatedUsers = JSON.parse(await fs.readFile(configPath, "utf8"));
    assertEquals(updatedUsers[0].password, undefined);
    assertEquals(updatedUsers[0].username, "testUser");
  });

  it("should log when no sensitive data to remove", async () => {
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    const testUsers = [
      {
        username: "testUser",
        maxFollowsPerDay: 10,
        maxFollowsPerHour: 5,
      },
    ];

    await fs.outputFile(configPath, JSON.stringify(testUsers, null, 2));

    optionsRepository.setOptions(testUsers[0] as unknown as InstaCoffeeOptions);

    const logSpy = spy(logger, "log");

    await userService.removeUserSensitiveData();

    assertEquals(
      logSpy.calls.some((call) =>
        call.args.some(
          (arg) =>
            typeof arg === "string" &&
            arg.includes("No sensitive data to remove")
        )
      ),
      true
    );
  });

  it("should throw error when user not found in config", async () => {
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    const testUsers = [
      {
        username: "otherUser",
        password: "password",
      },
    ];

    const incorrectUsers = [
      {
        username: "testUser",
        password: "wrongPassword",
      },
    ];

    await fs.outputFile(configPath, JSON.stringify(incorrectUsers, null, 2));

    optionsRepository.setOptions(testUsers[0] as unknown as InstaCoffeeOptions);

    assertRejects(
      async () => await userService.removeUserSensitiveData(),
      Error,
      "User not found in users.json"
    );
  });

  it("should save user stats successfully", async () => {
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    const testUsers = [
      {
        username: "testUser",
      },
    ];

    await fs.outputFile(configPath, JSON.stringify(testUsers, null, 2));

    optionsRepository.setOptions(testUsers[0] as unknown as InstaCoffeeOptions);

    const origNavigate = pageService.navigateToUserAndGetData;
    pageService.navigateToUserAndGetData = () =>
      Promise.resolve({
        edge_followed_by: { count: 150 },
      } as unknown as UserData);

    const dbSpy = spy(db, "saveStats");

    await userService.saveStats();

    pageService.navigateToUserAndGetData = origNavigate;

    assertEquals(dbSpy.calls.length, 1);
    assertEquals(dbSpy.calls[0].args[0], 150);
  });

  it("should log error when user not found for stats", async () => {
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    const testUsers = [
      {
        username: "testUser",
      },
    ];

    await fs.outputFile(configPath, JSON.stringify(testUsers, null, 2));

    optionsRepository.setOptions(testUsers[0] as unknown as InstaCoffeeOptions);

    const origNavigate = pageService.navigateToUserAndGetData;
    pageService.navigateToUserAndGetData = () => Promise.resolve(undefined);

    const errorSpy = spy(logger, "error");

    await userService.saveStats();

    pageService.navigateToUserAndGetData = origNavigate;

    assertEquals(
      errorSpy.calls.some((call) =>
        call.args.some(
          (arg) =>
            typeof arg === "string" &&
            arg.includes("Failed to save stats. User was not found.")
        )
      ),
      true
    );
  });

  it("should log error when no follower count for stats", async () => {
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    const testUsers = [
      {
        username: "testUser",
      },
    ];

    await fs.outputFile(configPath, JSON.stringify(testUsers, null, 2));

    optionsRepository.setOptions(testUsers[0] as unknown as InstaCoffeeOptions);

    const origNavigate = pageService.navigateToUserAndGetData;
    pageService.navigateToUserAndGetData = () =>
      Promise.resolve({
        edge_followed_by: { count: 0 },
      } as unknown as UserData);

    const errorSpy = spy(logger, "error");

    await userService.saveStats();

    pageService.navigateToUserAndGetData = origNavigate;

    assertEquals(
      errorSpy.calls.some((call) =>
        call.args.some(
          (arg) =>
            typeof arg === "string" &&
            arg.includes("Failed to save stats. No result.")
        )
      ),
      true
    );
  });

  it("should check if user sent welcome message", async () => {
    const originalMethod = db.getWelcomeMessage;

    db.getWelcomeMessage = () =>
      Promise.resolve({ message: "Welcome!" } as unknown as WelcomeMessage);
    const result = await userService.sentWelcomeMessage("testUser");
    assertEquals(result, true);

    db.getWelcomeMessage = () => Promise.resolve(undefined);
    const result2 = await userService.sentWelcomeMessage("testUser");
    assertEquals(result2, false);

    db.getWelcomeMessage = originalMethod;
  });

  it("should log unfollowing non-mutual followers", async () => {
    const configPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "config",
      "users.json"
    );

    const testUsers = [
      {
        username: "testUser",
        excludeUsers: [],
      },
    ];

    await fs.outputFile(configPath, JSON.stringify(testUsers, null, 2));

    optionsRepository.setOptions(testUsers[0] as unknown as InstaCoffeeOptions);

    const origNavigate = pageService.navigateToUserAndGetData;
    const origGetPrevFollowed = db.getPrevFollowedUsers;
    const origGetPrevUnfollowed = db.getPrevUnfollowedUsers;
    const origSafelyUnfollow = pageService.safelyUnfollowUserList;

    pageService.navigateToUserAndGetData = () =>
      Promise.resolve({ id: "123" } as unknown as UserData);
    db.getPrevFollowedUsers = () => Promise.resolve([]);
    db.getPrevUnfollowedUsers = () => Promise.resolve([]);
    pageService.safelyUnfollowUserList = () => Promise.resolve(0);

    const logSpy = spy(logger, "log");

    await userService.unfollowNonMutualFollowers(5);

    pageService.navigateToUserAndGetData = origNavigate;
    db.getPrevFollowedUsers = origGetPrevFollowed;
    db.getPrevUnfollowedUsers = origGetPrevUnfollowed;
    pageService.safelyUnfollowUserList = origSafelyUnfollow;

    assertEquals(
      logSpy.calls.some((call) =>
        call.args.some(
          (arg) =>
            typeof arg === "string" &&
            arg.includes("Unfollowing non-mutual followers (limit 5)")
        )
      ),
      true
    );
  });
});
