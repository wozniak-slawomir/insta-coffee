// Too many problems with stubbing tests, stop for now

import {
  assertSpyCall,
  assertSpyCalls,
  restore,
  spy,
  stub,
} from "@std/testing/mock";
import { CookieService } from "./cookieService.ts";
import { logger } from "../utils.ts";
import { Browser } from "puppeteer";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { join } from "@std/path/join";

Deno.test(
  "Tryloadcookies should load cookies and save them in browser",
  async () => {
    restore();
    Deno.env.set("APP_BASE_PATH", "/app");
    const cookies = [
      { name: "cookie1", value: "value1" },
      { name: "cookie2", value: "value2" },
    ];
    const browser = {
      setCookie: () => {},
      cookies: () => cookies,
    } as unknown as Browser;

    const cookieService = new CookieService();
    // @ts-ignore tests only
    cookieService.pageService = { browser };
    cookieService.username = "username";
    const setCookieSpy = spy(browser, "setCookie");
    const errorSpy = spy(logger, "error");

    const readFileStub = stub(
      fs,
      "readFile",
      () => JSON.stringify(cookies, null, 2),
    );

    await cookieService.tryLoadCookies();

    assertSpyCall(readFileStub, 0, {
      args: [
        join(
          Deno.env.get("APP_BASE_PATH") as string,
          "data",
          "username",
          "/cookies.json",
        ),
      ],
    });
    assertSpyCall(setCookieSpy, 0, {
      args: [cookies[0]],
    });
    assertSpyCall(setCookieSpy, 1, {
      args: [cookies[1]],
    });
    assertSpyCalls(errorSpy, 0);

    setCookieSpy.restore();
    errorSpy.restore();
  },
);

Deno.test(
  "Tryloadcookies should log an error if no cookies found",
  async () => {
    restore();
    const browser = {
      setCookie: () => {},
    } as unknown as Browser;

    const cookieService = new CookieService();
    // @ts-ignore tests only
    cookieService.pageService = { browser };
    cookieService.username = "username";
    const errorSpy = spy(logger, "error");

    stub(fs, "readFile", () => {
      throw new Error("No cookies found");
    });

    await cookieService.tryLoadCookies();

    assertSpyCalls(errorSpy, 1);

    errorSpy.restore();
  },
);

Deno.test("trySaveCookies should save cookies into filesystem", async () => {
  restore();
  Deno.env.set("APP_BASE_PATH", "/app");
  const browser = {
    cookies: () => [
      { name: "cookie1", value: "value1" },
      { name: "cookie2", value: "value2" },
    ],
  } as unknown as Browser;

  const cookieService = new CookieService();
  // @ts-ignore tests only
  cookieService.pageService = { browser };
  cookieService.username = "username";
  const errorSpy = spy(logger, "error");
  const stringifiedCookies = JSON.stringify(browser.cookies(), null, 2);

  const fsSaveStub = stub(fs, "outputFile", () => stringifiedCookies);

  await cookieService.trySaveCookies();

  assertSpyCall(fsSaveStub, 0, {
    args: [
      join(
        Deno.env.get("APP_BASE_PATH") as string,
        "data",
        "username",
        "/cookies.json",
      ),
      stringifiedCookies,
    ],
  });
  assertSpyCalls(errorSpy, 0);

  errorSpy.restore();
});

Deno.test(
  "trySaveCookies should log an error if saving cookies fails",
  async () => {
    restore();
    const browser = {
      cookies: () => {
        throw new Error("Failed to save cookies");
      },
    } as unknown as Browser;

    const cookieService = new CookieService();
    // @ts-ignore tests only
    cookieService.pageService = { browser };
    cookieService.username = "username";
    const errorSpy = spy(logger, "error");

    await cookieService.trySaveCookies();

    assertSpyCalls(errorSpy, 1);

    errorSpy.restore();
  },
);

Deno.test("tryDeleteCookies should delete cookies", async () => {
  restore();
  Deno.env.set("APP_BASE_PATH", "/app");
  const browser = {} as unknown as Browser;

  const cookieService = new CookieService();
  // @ts-ignore tests only
  cookieService.pageService = { browser };
  cookieService.username = "username";
  const logStub = spy(logger, "log");

  const unlinkStub = stub(fs, "unlink");

  await cookieService.tryDeleteCookies();

  assertSpyCalls(logStub, 1);
  assertSpyCall(unlinkStub, 0, {
    args: [
      join(
        Deno.env.get("APP_BASE_PATH") as string,
        "data",
        "username",
        "/cookies.json",
      ),
    ],
  });

  logStub.restore();
});

Deno.test(
  "tryDeleteCookies should log an error if no cookies to delete",
  async () => {
    restore();
    Deno.env.set("APP_BASE_PATH", "/app");
    const browser = {} as unknown as Browser;

    const cookieService = new CookieService();
    // @ts-ignore tests only
    cookieService.pageService = { browser };
    cookieService.username = "username";
    const errorSpy = spy(logger, "error");

    const unlinkStub = stub(fs, "unlink", () => {
      throw new Error("Error");
    });

    await cookieService.tryDeleteCookies();

    assertSpyCalls(errorSpy, 1);
    assertSpyCall(unlinkStub, 0, {
      args: [
        join(
          Deno.env.get("APP_BASE_PATH") as string,
          "data",
          "username",
          "/cookies.json",
        ),
      ],
    });

    errorSpy.restore();
  },
);
