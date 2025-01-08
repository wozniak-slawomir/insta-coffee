import { assertSpyCall, assertSpyCalls, spy } from "@std/testing/mock";
import { ChecksService } from "./checksService.ts";
import { logger } from "../utils.ts";

Deno.test(
  "checkReachedFollowedUserDayLimit logs if daily follow limit reached",
  async () => {
    const mockDb = { getNumFollowedUsersThisTimeUnit: () => 10 };
    const mockOptions = { getOptions: () => ({ maxFollowsPerDay: 5 }) };
    const loggerSpy = spy(logger, "log");

    const checksService = new ChecksService();
    // @ts-expect-error
    checksService.db = mockDb;
    // @ts-expect-error
    checksService.optionsRepository = mockOptions;

    await checksService.checkReachedFollowedUserDayLimit();
    assertSpyCall(loggerSpy, 0, {
      args: ["Have reached daily follow/unfollow limit."],
    });

    loggerSpy.restore();
  },
);

Deno.test(
  "checkReachedFollowedUserHourLimit logs if hourly limit reached",
  async () => {
    const mockDb = { getNumFollowedUsersThisTimeUnit: () => 7 };
    const mockOptions = { getOptions: () => ({ maxFollowsPerHour: 5 }) };
    const loggerSpy = spy(logger, "log");

    const checksService = new ChecksService();
    // @ts-expect-error
    checksService.db = mockDb;
    // @ts-expect-error
    checksService.optionsRepository = mockOptions;

    await checksService.checkReachedFollowedUserHourLimit();
    assertSpyCall(loggerSpy, 0, {
      args: ["Have reached hourly follow rate limit."],
    });
    assertSpyCalls(loggerSpy, 1);

    loggerSpy.restore();
  },
);

Deno.test(
  "checkReachedLikedUserDayLimit logs if daily like limit reached",
  async () => {
    const mockDb = { getNumLikesThisTimeUnit: () => 12 };
    const mockOptions = { getOptions: () => ({ maxLikesPerDay: 10 }) };
    const loggerSpy = spy(logger, "log");

    const checksService = new ChecksService();
    // @ts-expect-error
    checksService.db = mockDb;
    // @ts-expect-error
    checksService.optionsRepository = mockOptions;

    await checksService.checkReachedLikedUserDayLimit();
    assertSpyCall(loggerSpy, 0, {
      args: ["Have reached daily like rate limit."],
    });
    assertSpyCalls(loggerSpy, 1);

    loggerSpy.restore();
  },
);

Deno.test("throttle checks all limits", async () => {
  const mockDb = {
    getNumFollowedUsersThisTimeUnit: () => 0,
    getNumLikesThisTimeUnit: () => 0,
  };
  const mockOptions = {
    getOptions: () => ({
      maxFollowsPerDay: 5,
      maxFollowsPerHour: 5,
      maxLikesPerDay: 5,
    }),
  };
  const loggerSpy = spy(logger, "log");

  const checksService = new ChecksService();
  // @ts-expect-error
  checksService.db = mockDb;
  // @ts-expect-error
  checksService.optionsRepository = mockOptions;

  const dayFollowSpy = spy(checksService, "checkReachedFollowedUserDayLimit");
  const hourFollowSpy = spy(checksService, "checkReachedFollowedUserHourLimit");
  const dayLikeSpy = spy(checksService, "checkReachedLikedUserDayLimit");

  await checksService.throttle();
  assertSpyCalls(loggerSpy, 0);
  assertSpyCalls(dayFollowSpy, 1);
  assertSpyCalls(hourFollowSpy, 1);
  assertSpyCalls(dayLikeSpy, 1);

  loggerSpy.restore();
  dayFollowSpy.restore();
  hourFollowSpy.restore();
  dayLikeSpy.restore();
});
