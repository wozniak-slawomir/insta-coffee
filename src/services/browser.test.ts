import { assertEquals, assertRejects } from "jsr:@std/assert";
import { stub } from "@std/testing/mock";
import { Browser } from "./browser.ts";
import puppeteer from "puppeteer";
import { setEnvForTests } from "../utils.ts";

await setEnvForTests();

Deno.test(
  "Browser init should create an instance of browser and return it",
  async () => {
    const browserInstance = new Browser();
    const launchStub = stub(puppeteer, "launch", async () => {
      return await Promise.resolve(
        "Launch works" as unknown as puppeteer.Browser,
      );
    });
    const browser = await browserInstance.init();
    assertEquals(browser !== null, true);

    launchStub.restore(); // Restore original function
  },
);

Deno.test(
  "Browser init should throw an error if puppeteer.launch fails",
  async () => {
    const browserInstance = new Browser();
    const launchStub = stub(puppeteer, "launch", async () => {
      return await Promise.reject("Launch failed");
    });

    await assertRejects(async () => {
      await browserInstance.init();
    }, "Launch failed");

    launchStub.restore(); // Restore original function
  },
);
