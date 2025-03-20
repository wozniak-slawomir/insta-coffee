import { Page } from "puppeteer";
import { INSTAGRAM_URL } from "./const/const.ts";
import { EnvSchema } from "./types.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { join } from "@std/path/join";
import { load } from "@std/dotenv";

// Optional: Custom logger with timestamps
export const log = (fn: keyof Console, ...args: any[]) => {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const day = today.getDate();
  const date = `${year}-${month}-${day}`;

  fs.ensureFileSync(join(Deno.env.get("LOGS_PATH") as string, `${date}.log`));
  fs.appendFileSync(
    join(Deno.env.get("LOGS_PATH") as string, `${date}.log`),
    `${today.toISOString()} ${args?.join(" ") ?? ""}\n`,
  );
  // @ts-ignore TODO
  return console[fn](today.toISOString(), ...args);
};
export const logger = Object.fromEntries(
  ["log", "info", "debug", "error", "trace", "warn"].map(
    // @ts-ignore TODO
    (fn: keyof Console) => [fn, (...args: any[]) => log(fn, ...args)],
  ),
);

// https://stackoverflow.com/questions/14822153/escape-single-quote-in-xpath-with-nokogiri
// example str: "That's mine", he said.
export const escapeXpathStr = (str: string) => {
  const parts = str.split("'").map((token) => `'${token}'`);
  if (parts.length === 1) return `${parts[0]}`;
  const str2 = parts.join(', "\'", ');
  return `concat(${str2})`;
};

// NOTE duplicated inside puppeteer page
export function shuffleArray<T>(arrayIn: T[]) {
  const array = [...arrayIn];
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]]; // eslint-disable-line no-param-reassign
  }
  return array;
}

export const validateEnv = (env: Deno.Env) => {
  Object.entries(EnvSchema).forEach(([key, value]) => {
    if (value.required && !env.get(key)) {
      throw new Error(
        `Missing required ENV key: ${key}. Did you fill the .env file?`,
      );
    } else if (!env.get(key)) {
      logger.warn(`Missing optional ENV key: ${key}`);
    }
  });
};

export const sleepFixed = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const sleep = (ms: number, deviation = 1) => {
  let msWithDev = (Math.random() * deviation + 1) * ms;

  if (Deno.env.get("DRY_RUN")) msWithDev = Math.min(3000, msWithDev); // for dryRun, no need to wait so long

  logger.log("Waiting", (msWithDev / 1000).toFixed(2), "sec");

  return sleepFixed(msWithDev);
};

export const getUserPageUrl = (username: string) =>
  `${INSTAGRAM_URL}/${encodeURIComponent(username)}`;

//TODO: Will test in integration tests
export const rebrowserCheck = async (page: Page) => {
  await page.goto("https://bot-detector.rebrowser.net/");
  // @ts-ignore will exist
  await page.evaluate(() => window.dummyFn());
  // @ts-ignore will exist
  await page.evaluate(() => document.getElementById("detections-json"));
  await page
    .mainFrame()
    // @ts-ignore will exist
    .isolatedRealm()
    // @ts-ignore will exist
    .evaluate(() => document.getElementsByClassName("div"));
  // @ts-ignore will exist
  await page.evaluate(() => document.getElementsByClassName("div"));
  const testResults = await page.evaluate(
    (element) => element.value,
    await page.$("#detections-json"),
  );
  const parsedResults = JSON.parse(testResults);
  const finalRating = parsedResults.reduce(
    // @ts-ignore will exist
    (sum, { rating }) => sum - rating,
    0,
  );
  if (finalRating < 3) {
    logger.error("Rebrowser bot detected, exiting");
    throw new Error("Bot detected");
  }
  logger.info("Rebrowser bot check passed with results:", `${finalRating}/7`);
};

//TODO: Will test in integration tests
export const sannySoftCheck = async (page: Page) => {
  await page.goto("https://bot.sannysoft.com/");
  const [firstTable, secondTable] = await page.$$("table");
  let resultCount = 0;

  for (const table of [firstTable, secondTable]) {
    const allTestsAmount = (await table.$$("tr")).length - 1;
    const passedTestsAmount = (await table.$$("tr td.passed")).length;

    resultCount += passedTestsAmount - (allTestsAmount - passedTestsAmount);
  }

  resultCount -= 1; // -1 for header

  if (resultCount < 25) {
    logger.error("Sannysoft bot detected, exiting");
    throw new Error("Bot detected");
  }
  logger.info("Sannysoft bot check passed with results:", `${resultCount}/31`);
};

//TODO: Will test in integration tests
export const fingerprintBotCheck = async (page: Page) => {
  await page.goto("https://fingerprint.com/products/bot-detection/");
  const result = await page.waitForSelector(
    `::-p-text(${escapeXpathStr("You are not a bot")})`,
  );
  if (!result) {
    logger.error("Fingerprint bot detected, exiting");
    throw new Error("Bot detected");
  }
  logger.info("Fingerprint bot check passed");
};

//TODO: Will test in integration tests
export const headlessTest = async (page: Page) => {
  await page.goto("https://arh.antoinevastel.com/bots/areyouheadless");
  await sleep(3000);

  let result = await page.$(
    `::-p-text(${escapeXpathStr("You are not Chrome headless")})`,
  );

  if (result) {
    logger.info("Headless browser check passed");
    return;
  }

  result = await page.$(
    `::-p-text(${escapeXpathStr("You are Chrome headless")})`,
  );

  if (result) {
    throw new Error("Headless bot detected");
  }

  throw new Error("Headless browser check failed. Cannot find any result.");
};

export const botTests = async (page: Page) => {
  await headlessTest(page);
  await rebrowserCheck(page);
  await sannySoftCheck(page);
  await fingerprintBotCheck(page);
};

export const getPrevMidnight = () => {
  return new Date(new Date().setHours(0, 0, 0, 0)).getTime();
};

export const getBackXDays = (days: number) => {
  return getPrevMidnight() - days * 24 * 60 * 60 * 1000; // days * hours * minutes * seconds * milliseconds
};

export const shouldSendMailToday = (lastMailSent: number) => {
  return lastMailSent < getPrevMidnight();
};

export const isToday = (date: Date) => {
  return date.toDateString() === new Date().toDateString();
};

/**
 * Sets the environment variables for the tests.
 * This is needed because the tests are run in a different process in GitHub Actions.
 * No idea why env variables are not loaded properly there.
 */
export const setEnvForTests = async () => {
  const temp = await load({
    envPath: "./.env.tests",
  });
  Object.entries(temp).forEach(([key, value]) => {
    Deno.env.set(key, value);
  });
};