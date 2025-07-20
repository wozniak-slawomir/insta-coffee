import { assertSpyCall, assertSpyCalls, spy, stub, restore } from "@std/testing/mock";
import { afterEach, beforeEach, describe, it } from "jsr:@std/testing/bdd";
import { PageService } from "../services/pageService.ts";
import { logger } from "../utils.ts";
import { ElementHandle, Page } from "puppeteer";
import { INSTAGRAM_URL } from "../const/const.ts";
import { assert, assertEquals, assertRejects } from "@std/assert";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { myContainer } from "../inversify.config.ts";
import { TYPES } from "../symbols.ts";

describe("PageService tests", () => {
  let pageService: PageService;

  beforeEach(() => {
    pageService = myContainer.get<PageService>(TYPES.PageService);
  });

  afterEach(() => {
    restore();
  });

it(
  "Should not take a screenshot if TAKE_SCREENSHOTS is not set",
  async () => {
    Deno.env.delete("TAKE_SCREENSHOTS");

    const page = {
      screenshot: () => {},
    } as unknown as Page;

    pageService.page = page;
    pageService.username = "username";
    const logSpy = spy(logger, "log");
    const pageSpy = spy(page, "screenshot");

    await pageService.takeScreenshot();

    assertSpyCalls(pageSpy, 0);
    assertSpyCalls(logSpy, 0);

    logSpy.restore();
  },
);

it("Should take a screenshot", async () => {
  Deno.env.set("TAKE_SCREENSHOTS", "true");
  const page = {
    screenshot: () => {},
  } as unknown as Page;

  const ensureDirStub = stub(fs, "ensureDirSync");
  pageService.page = page;
  pageService.username = "username";
  const logSpy = spy(logger, "log");
  const pageSpy = spy(page, "screenshot");

  await pageService.takeScreenshot();

  assertSpyCalls(pageSpy, 1);
  assertSpyCalls(logSpy, 1);

  pageSpy.restore();
  logSpy.restore();
  ensureDirStub.restore();
});

it(
  "Take screenshot should log an error if screenshot fails",
  async () => {
    Deno.env.set("TAKE_SCREENSHOTS", "true");
    const page = {
      screenshot: () => {
        throw new Error("Screenshot failed");
      },
    } as unknown as Page;

    const ensureDirStub = stub(fs, "ensureDirSync");
    pageService.page = page;
    pageService.username = "username";
    const errorSpy = spy(logger, "error");

    await pageService.takeScreenshot();

    assertSpyCalls(errorSpy, 1);
    assert(errorSpy.calls[0].args[0], "Failed to take a screenshot");

    errorSpy.restore();
    ensureDirStub.restore();
  },
);

it("goto should navigate to a URL", async () => {
  const page = {
    goto: () => {},
  } as unknown as Page;

  pageService.page = page;
  pageService.username = "username";
  const goToSpy = spy(page, "goto");

  const url = "https://example.com";
  await pageService.gotoUrl(url);

  assertSpyCalls(goToSpy, 1);
  assertEquals(goToSpy.calls[0].args[0], url);

  goToSpy.restore();
});

it("PageService should navigate to Instagram home", async () => {
  const page = {
    goto: () => {},
  } as unknown as Page;

  pageService.page = page;
  pageService.username = "username";
  const goToSpy = spy(page, "goto");

  await pageService.goHome();

  assertSpyCalls(goToSpy, 1);
  assertEquals(goToSpy.calls[0].args[0], `${INSTAGRAM_URL}/?hl=en`);

  goToSpy.restore();
});

/* 
// This test is for a method that no longer exists - gotoWithRetry
it("gotoWithRetry should navigate to a URL with retries", async () => {
  const page = {
    goto: () => ({
      status: () => 560,
    }),
  } as unknown as Page;
  Deno.env.set("DRY_RUN", "true");

  pageService.page = page;
  const goToSpy = spy(page, "goto");

  const url = "https://example.com";
  await assertRejects(
    async () => await pageService.gotoWithRetry(url, 2),
    Error,
    "Navigate to user failed after 2 attempts, last status: 560",
  );

  assertSpyCalls(goToSpy, 2);

  goToSpy.restore();
});
*/

/*
// This test is for a method that no longer exists - gotoWithRetry
it(
  "gotoWithRetry should succeed if status is not 560 or 429",
  async () => {
    const page = {
      goto: () => ({
        status: () => 200,
      }),
    } as unknown as Page;

    pageService.page = page;
    const goToSpy = spy(page, "goto");

    const url = "https://example.com";
    const status = await pageService.gotoWithRetry(url);

    assertEquals(status, 200);
    assertSpyCalls(goToSpy, 1);

    goToSpy.restore();
  },
);
*/

it("tryPressButton should press the button if it exists", async () => {
  const element = {
    click: () => {},
  } as unknown as ElementHandle;
  const page = {
    $: () => element,
  } as unknown as Page;

  pageService.page = page;
  pageService.username = "username";
  const warnSpy = spy(logger, "warn");
  const clickSpy = spy(element, "click");

  await pageService.tryPressButton(await page.$(""), "Test Button", 0);

  assertSpyCalls(warnSpy, 0);
  assertSpyCalls(clickSpy, 1);

  warnSpy.restore();
  clickSpy.restore();
});

it(
  "tryPressButton should log a warning if the button does not exist",
  async () => {
    const page = {
      $: () => null,
    } as unknown as Page;

    pageService.page = page;
    pageService.username = "username";
    const warnSpy = spy(logger, "warn");

    await pageService.tryPressButton(await page.$(""), "Test Button");

    assertSpyCall(warnSpy, 0, {
      args: ["Button not found: Test Button"],
    });

    warnSpy.restore();
  },
);

it(
  "tryPressButton should log a warning if clicking the button fails",
  async () => {
    const element = {
      click: () => {
        throw new Error("Click failed");
      },
    } as unknown as ElementHandle;
    const page = {
      $: () => element,
    } as unknown as Page;

    const ensureDirStub = stub(fs, "ensureDirSync");
    pageService.page = page;
    pageService.username = "username";
    const warnSpy = spy(logger, "warn");
    const clickSpy = spy(element, "click");

    await pageService.tryPressButton(await page.$(""), "Test Button");

    assertSpyCall(warnSpy, 1, {
      args: ["Failed to press button: Test Button"],
    });
    assertSpyCalls(clickSpy, 1);

    warnSpy.restore();
    clickSpy.restore();
    ensureDirStub.restore();
  },
);

it(
  "goToUser - should navigate to user page successfully",
  async () => {
    const page = {
      url: () => "https://www.instagram.com/",
      goto: async () => await Promise.resolve({ status: () => 200 }),
      $: async (selector: string) =>
        await Promise.resolve(selector.includes("username") ? {} : null),
    } as unknown as Page;
    pageService.page = page;
    pageService.username = "username";

    const gotoStub = stub(
      pageService,
      "gotoUrl",
      async () => await Promise.resolve(200),
    );

    const result = await pageService.goToUser("username");
    assertEquals(result, true);
    assertSpyCalls(gotoStub, 1);
    assertSpyCall(gotoStub, 0, {
      args: ["https://www.instagram.com/username"],
    });

    gotoStub.restore();
  },
);

it("goToUser - should return false for 404 status", async () => {
  const page = {
    url: () => "https://www.instagram.com/",
  } as unknown as Page;
  pageService.page = page;
  pageService.username = "username";
  const gotoStub = stub(
    pageService,
    "gotoUrl",
    async () => await Promise.reject(new Error("User page returned 404")),
  );

  await assertRejects(
    async () => await pageService.goToUser("username"),
    Error,
    "User page returned 404",
  );
  gotoStub.restore();
});

/*
// This test is for a method that no longer exists - navigateToUserWithCheck
it(
  "navigateToUserWithCheck - should throw error if user not found",
  async () => {
    const page = {
      url: () => "https://www.instagram.com/",
      screenshot: async () => {},
    } as unknown as Page;
    pageService.page = page;
    stub(
      pageService,
      "gotoWithRetry",
      async () => await Promise.reject(new Error("User not found")),
    );

    await assertRejects(
      async () => {
        await pageService.navigateToUserWithCheck("username");
      },
      Error,
      "User not found",
    );
  },
);
*/

it(
  "checkActionBlocked should throw an error if action is blocked",
  async () => {
    pageService.page = {} as Page;
    pageService.username = "username";
    const isActionBlockedStub = stub(
      pageService,
      "isActionBlocked",
      async () => await Promise.resolve(true),
    );

    await assertRejects(
      async () => await pageService.checkActionBlocked(),
      Error,
      "Aborted session due to action blocked",
    );

    isActionBlockedStub.restore();
  },
);

it(
  "checkActionBlocked should not throw an error if action is not blocked",
  async () => {
    pageService.page = {} as Page;
    pageService.username = "username";
    const isActionBlockedStub = stub(
      pageService,
      "isActionBlocked",
      async () => await Promise.resolve(false),
    );

    await pageService.checkActionBlocked();

    isActionBlockedStub.restore();
  },
);

});
