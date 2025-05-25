import { afterEach, beforeEach, describe, it } from "jsr:@std/testing/bdd";
import { restore } from "@std/testing/mock";
import { CookieService } from "./cookieService.ts";
import { myContainer } from "../inversify.config.ts";
import { TYPES } from "../symbols.ts";
import { PageService } from "./pageService.ts";
import { join } from "@std/path/join";
import { Database } from "./db.ts";
import { sleep } from "../utils.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { assertEquals } from "@std/assert/equals";

describe("CookieService integration tests", () => {
  let cookieService: CookieService;
  let pageService: PageService;
  let db: Database;

  beforeEach(async () => {
    db = myContainer.get<Database>(TYPES.Database);
    await db.initNewDb("testUser");
    pageService = myContainer.get<PageService>(TYPES.PageService);
    await pageService.initPageService("testUser");
    cookieService = myContainer.get<CookieService>(TYPES.CookieService);
    cookieService.initCookieService("testUser");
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
    await fs.remove(userDataPath);

    await pageService.browser.close();
    await sleep(1000); // Let browser close. Otherwise it leaks memory
    await fs.remove(logsPath);
    restore();
  });

  it("should load cookies and save them in the browser", async () => {
    const cookies = [
      { name: "testCookie1", value: "value1", domain: "example.com" },
      { name: "testCookie2", value: "value2", domain: "example.com" },
    ];

    const cookiesPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser",
      "cookies.json"
    );
    await fs.outputFile(cookiesPath, JSON.stringify(cookies, null, 2));

    await cookieService.tryLoadCookies();

    const browserCookies = await myContainer
      .get<PageService>(TYPES.PageService)
      .browser.cookies();
    assertEquals(
      browserCookies.some(
        (c) => c.name === "testCookie1" && c.value === "value1"
      ),
      true
    );
    assertEquals(
      browserCookies.some(
        (c) => c.name === "testCookie2" && c.value === "value2"
      ),
      true
    );
  });

  it("should log an error if no cookies are found", async () => {
    const cookiesPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser",
      "cookies.json"
    );

    await fs.remove(cookiesPath);

    await cookieService.tryLoadCookies();

    const logsPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "logs",
      `${new Date().getFullYear()}-${
        new Date().getMonth() + 1
      }-${new Date().getDate()}.log`
    );

    const logs = await fs.readFile(logsPath, "utf8");
    assertEquals(logs.includes("No cookies found"), true);
  });

  it("should save cookies to the filesystem", async () => {
    const cookiesPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser",
      "cookies.json"
    );

    const cookies = [
      { name: "testCookie1", value: "value1", domain: "example.com" },
      { name: "testCookie2", value: "value2", domain: "example.com" },
    ];

    await pageService.browser.setCookie(...(cookies as any));

    await fs.remove(cookiesPath);

    await cookieService.trySaveCookies();

    const savedCookies = JSON.parse(await fs.readFile(cookiesPath, "utf8"));
    assertEquals(Array.isArray(savedCookies), true);
    assertEquals(savedCookies.length > 0, true);
    assertEquals(
      savedCookies.some(
        (c: any) => c.name === "testCookie1" && c.value === "value1"
      ),
      true
    );
    assertEquals(
      savedCookies.some(
        (c: any) => c.name === "testCookie2" && c.value === "value2"
      ),
      true
    );

    await fs.remove(cookiesPath);
  });

  it("should log an error if saving cookies fails", async () => {
    // Force pageService.browser to be closed to cause an error when trying to save cookies
    await pageService.browser.close();

    await cookieService.trySaveCookies();

    const logsPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "logs",
      `${new Date().getFullYear()}-${
        new Date().getMonth() + 1
      }-${new Date().getDate()}.log`
    );

    const logs = await fs.readFile(logsPath, "utf8");
    assertEquals(logs.includes("Failed to save cookies"), true);
  });

  it("should delete cookies from the filesystem", async () => {
    const cookiesPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser",
      "cookies.json"
    );

    const cookies = [
      { name: "testCookie1", value: "value1", domain: "example.com" },
      { name: "testCookie2", value: "value2", domain: "example.com" },
    ];
    await fs.outputFile(cookiesPath, JSON.stringify(cookies, null, 2));

    assertEquals(await fs.pathExists(cookiesPath), true);

    await cookieService.tryDeleteCookies();

    assertEquals(await fs.pathExists(cookiesPath), false);
  });

  it("should save localStorage to the filesystem", async () => {
    const storagePath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser",
      "localStorage.json"
    );

    // Set up test local storage items
    await pageService.page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("testKey1", "testValue1");
      localStorage.setItem("testKey2", "testValue2");
    });

    await fs.remove(storagePath);
    assertEquals(await fs.pathExists(storagePath), false);

    await cookieService.saveLocalStorage();

    // Verify the file was created
    assertEquals(await fs.pathExists(storagePath), true);

    // Verify the content of the file
    const savedStorage = JSON.parse(await fs.readFile(storagePath, "utf8"));
    assertEquals(savedStorage["testKey1"], "testValue1");
    assertEquals(savedStorage["testKey2"], "testValue2");
  });

  it("should log an error if saving localStorage fails", async () => {
    // Force pageService.page to be null to cause an error
    const originalPage = pageService.page;
    pageService.page = null as any;

    await cookieService.saveLocalStorage();

    const logsPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "logs",
      `${new Date().getFullYear()}-${
        new Date().getMonth() + 1
      }-${new Date().getDate()}.log`
    );

    const logs = await fs.readFile(logsPath, "utf8");
    assertEquals(logs.includes("Failed to save local storage"), true);

    // Restore original page
    pageService.page = originalPage;
  });

  it("should restore localStorage from the filesystem", async () => {
    const storagePath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser",
      "localStorage.json"
    );

    // Create test localStorage file
    const storageData = {
      testKey1: "testValue1",
      testKey2: "testValue2",
    };
    await fs.outputFile(storagePath, JSON.stringify(storageData, null, 2));

    // Clear any existing localStorage
    await pageService.page.evaluate(() => {
      localStorage.clear();
    });

    await cookieService.restoreLocalStorage();

    // Verify localStorage was restored
    const result = await pageService.page.evaluate(() => {
      return {
        key1: localStorage.getItem("testKey1"),
        key2: localStorage.getItem("testKey2"),
      };
    });

    assertEquals(result.key1, "testValue1");
    assertEquals(result.key2, "testValue2");
  });

  it("should log an error if restoring localStorage fails", async () => {
    const storagePath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "data",
      "testUser",
      "localStorage.json"
    );

    // Remove the localStorage file to cause an error
    await fs.remove(storagePath);

    await cookieService.restoreLocalStorage();

    const logsPath = join(
      Deno.env.get("APP_BASE_PATH") as string,
      "logs",
      `${new Date().getFullYear()}-${
        new Date().getMonth() + 1
      }-${new Date().getDate()}.log`
    );

    const logs = await fs.readFile(logsPath, "utf8");
    assertEquals(logs.includes("Failed to restore local storage"), true);
  });
});
