import { assertSpyCalls, spy } from "@std/testing/mock";
import { PageService } from "./pageService.ts";
import { logger } from "./utils.ts";
import { Page } from "puppeteer";

Deno.test("PageService should take a screenshot", async () => {
  const page = {
    screenshot: () => {},
  } as unknown as Page;

  const pageService = new PageService(page);
  const logSpy = spy(logger, "log");
  const pageSpy = spy(page, "screenshot");

  await pageService.takeScreenshot();

  assertSpyCalls(pageSpy, 1);
  assertSpyCalls(logSpy, 1);

  logSpy.restore();
});

Deno.test("PageService should log an error if screenshot fails", async () => {
  const page = {
    screenshot: () => {
      throw new Error("Screenshot failed");
    },
  } as unknown as Page;

  const pageService = new PageService(page);
  const errorSpy = spy(logger, "error");

  await pageService.takeScreenshot();

  assertSpyCalls(errorSpy, 1);

  errorSpy.restore();
});
