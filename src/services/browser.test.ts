import { assertEquals, assertRejects } from "jsr:@std/assert";
import { stub } from "@std/testing/mock";
import { Browser } from "./browser.ts";
import puppeteer from "puppeteer";

Deno.test(
  "Browser init should create an instance of browser and return it",
  async () => {
    const browserInstance = new Browser();
    const launchStub = stub(puppeteer, "launch", async () => {
      return await Promise.resolve(
        "Launch works" as unknown as puppeteer.Browser
      );
    });
    const browser = await browserInstance.init("test-user-agent");
    assertEquals(browser !== null, true);

    launchStub.restore(); // Restore original function
  }
);

Deno.test(
  "Browser init should throw an error if puppeteer.launch fails",
  async () => {
    const browserInstance = new Browser();
    const launchStub = stub(puppeteer, "launch", async () => {
      return await Promise.reject("Launch failed");
    });

    await assertRejects(async () => {
      await browserInstance.init("test-user-agent");
    }, "Launch failed");

    launchStub.restore(); // Restore original function
  }
);

Deno.test(
  "Browser init should call puppeteer.launch with correct arguments",
  async () => {
    const browserInstance = new Browser();
    const testUserAgent = "test-user-agent";
    const expectedChromePath = "/usr/bin/google-chrome"; // Example path

    // Stub Deno.env.get to control the CHROME_PATH environment variable
    const envGetStub = stub(Deno.env, "get", (key: string) => {
      if (key === "CHROME_PATH") {
        return expectedChromePath;
      }
      return undefined; // or return the original Deno.env.get(key) if needed
    });

    const launchSpy = stub(puppeteer, "launch", async () => {
      return await Promise.resolve(
        "Launch works" as unknown as puppeteer.Browser
      );
    });

    await browserInstance.init(testUserAgent);

    assertEquals(launchSpy.calls.length, 1);
    const launchArgs = launchSpy.calls[0]
      .args[0] as puppeteer.PuppeteerLaunchOptions;

    assertEquals(launchArgs.headless, true);
    assertEquals(launchArgs.defaultViewport, { width: 1366, height: 768 });
    assertEquals(launchArgs.executablePath, expectedChromePath);
    assertEquals(launchArgs.args, [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-blink-features=AutomationControlled",
      `--user-agent=${testUserAgent}`,
    ]);

    launchSpy.restore();
    envGetStub.restore();
  }
);
