import { assertSpyCall, assertSpyCalls, spy, restore } from "@std/testing/mock";
import { describe, it, beforeEach, afterEach } from "jsr:@std/testing/bdd";
import { assertEquals } from "@std/assert/equals";
import { ChecksService } from "./checksService.ts";
import { logger } from "../utils.ts";
import { myContainer } from "../inversify.config.ts";
import { TYPES } from "../symbols.ts";
import type { Database } from "./db.ts";
import type { OptionsRepository } from "./optionsRepository.ts";
import type { FollowedUser, InstaCoffeeOptions } from "../types.ts";

describe("ChecksService tests", () => {
  let checksService: ChecksService;
  let mockDb: Partial<Database>;
  let mockOptionsRepository: Partial<OptionsRepository>;

  beforeEach(() => {
    mockDb = {
      getNumFollowedUsersThisTimeUnit: () => Promise.resolve(0),
      getPrevFollowedUser: (_username: string) => Promise.resolve(undefined),
    };
    mockOptionsRepository = {
      getOptions: () => ({} as InstaCoffeeOptions),
    };

    myContainer.snapshot();

    myContainer
      .rebind<Partial<Database>>(TYPES.Database)
      .toConstantValue(mockDb as Database);
    myContainer
      .rebind<Partial<OptionsRepository>>(TYPES.OptionsRepository)
      .toConstantValue(mockOptionsRepository as OptionsRepository);

    checksService = myContainer.get<ChecksService>(TYPES.ChecksService);
  });

  afterEach(() => {
    myContainer.restore();
    restore();
  });

  it("checkReachedFollowedUserDayLimit logs if daily follow limit reached", async () => {
    mockDb.getNumFollowedUsersThisTimeUnit = () => Promise.resolve(10);
    mockOptionsRepository.getOptions = () =>
      ({ maxFollowsPerDay: 5 } as InstaCoffeeOptions);

    const loggerSpy = spy(logger, "log");

    await checksService.checkReachedFollowedUserDayLimit();
    assertSpyCall(loggerSpy, 0, {
      args: ["Have reached daily follow/unfollow limit."],
    });
    assertSpyCalls(loggerSpy, 1);
  });

  it("checkReachedFollowedUserHourLimit logs if hourly limit reached", async () => {
    mockDb.getNumFollowedUsersThisTimeUnit = () => Promise.resolve(7);
    mockOptionsRepository.getOptions = () =>
      ({ maxFollowsPerHour: 5 } as InstaCoffeeOptions);

    const loggerSpy = spy(logger, "log");

    await checksService.checkReachedFollowedUserHourLimit();
    assertSpyCall(loggerSpy, 0, {
      args: ["Have reached hourly follow rate limit."],
    });
    assertSpyCalls(loggerSpy, 1);
  });

  it("throttle checks all limits", async () => {
    mockDb.getNumFollowedUsersThisTimeUnit = () => Promise.resolve(0);
    mockOptionsRepository.getOptions = () =>
      ({
        maxFollowsPerDay: 5,
        maxFollowsPerHour: 5,
      } as InstaCoffeeOptions);

    const loggerSpy = spy(logger, "log");

    const dayFollowSpy = spy(checksService, "checkReachedFollowedUserDayLimit");
    const hourFollowSpy = spy(
      checksService,
      "checkReachedFollowedUserHourLimit"
    );

    await checksService.throttle();

    assertSpyCalls(loggerSpy, 0);
    assertSpyCalls(dayFollowSpy, 1);
    assertSpyCalls(hourFollowSpy, 1);
  });

  it("haveRecentlyFollowedUser returns true if user was followed recently", async () => {
    const username = "testuser";
    const now = new Date().getTime();
    const fiveMinutesAgo = now - 5 * 60 * 1000;

    mockOptionsRepository.getOptions = () =>
      ({ dontUnfollowUntilTimeElapsed: 10 * 60 * 1000 } as InstaCoffeeOptions);
    mockDb.getPrevFollowedUser = (_username: string) =>
      Promise.resolve({
        username,
        time: fiveMinutesAgo,
        action: "follow",
        failed: 0,
      } as FollowedUser);

    const result = await checksService.haveRecentlyFollowedUser(username);
    assertEquals(result, true);
  });

  it("haveRecentlyFollowedUser returns false if user was followed long ago", async () => {
    const username = "testuser";
    const now = new Date().getTime();
    const twentyMinutesAgo = now - 20 * 60 * 1000;

    mockOptionsRepository.getOptions = () =>
      ({ dontUnfollowUntilTimeElapsed: 10 * 60 * 1000 } as InstaCoffeeOptions);
    mockDb.getPrevFollowedUser = (_username: string) =>
      Promise.resolve({
        username,
        time: twentyMinutesAgo,
        action: "follow",
        failed: 0,
      } as FollowedUser);

    const result = await checksService.haveRecentlyFollowedUser(username);
    assertEquals(result, false);
  });

  it("haveRecentlyFollowedUser returns false if user was never followed", async () => {
    const username = "testuser";
    mockOptionsRepository.getOptions = () =>
      ({ dontUnfollowUntilTimeElapsed: 10 * 60 * 1000 } as InstaCoffeeOptions);
    mockDb.getPrevFollowedUser = (_username: string) =>
      Promise.resolve(undefined);

    const result = await checksService.haveRecentlyFollowedUser(username);
    assertEquals(result, false);
  });
});
