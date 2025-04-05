import {
  assert,
  assertEquals,
  assertNotEquals,
  assertThrows,
} from "jsr:@std/assert";
import { assertSpyCalls, spy, stub } from "@std/testing/mock";
import { EnvSchema } from "./types.ts";
import { join } from "@std/path/join";
import {
  escapeXpathStr,
  getBackXDays,
  getPrevMidnight,
  isToday,
  log,
  logger,
  shouldSendMailToday,
  shuffleArray,
  sleep,
  sleepFixed,
  validateEnv,
} from "./utils.ts";

const requiredEnvKeys = Object.entries(EnvSchema)
  .filter(([, value]) => value.required)
  .map(([key]) => key);

const setRequiredEnv = (env: Map<string, string>) => {
  requiredEnvKeys.forEach((key) => env.set(key, "test"));
};

const amountOfOptionalEnvKeys = Object.keys(EnvSchema).length -
  requiredEnvKeys.length;

Deno.test("escapeXpathStr should escape single quotes in XPath string", () => {
  const input = "That's mine";
  const expected = "concat('That', \"'\", 's mine')";
  const result = escapeXpathStr(input);
  assertEquals(result, expected);
});
Deno.test("escapeXpathStr should handle strings without single quotes", () => {
  const input = "Hello World";
  const expected = "'Hello World'";
  const result = escapeXpathStr(input);
  assertEquals(result, expected);
});

Deno.test("escapeXpathStr should handle empty strings", () => {
  const input = "";
  const expected = "''";
  const result = escapeXpathStr(input);
  assertEquals(result, expected);
});

Deno.test("shuffleArray should shuffle the array", () => {
  const input = [1, 2, 3, 4, 5];
  const result = shuffleArray(input);
  assertEquals(result.length, input.length);
  assertEquals(new Set(result).size, input.length); // Ensure all elements are present
  assertEquals(result.sort(), input.sort()); // Ensure all elements are the same
});

Deno.test("shuffleArray should handle empty arrays", () => {
  const input: number[] = [];
  const result = shuffleArray(input);
  assertEquals(result.length, 0);
});

Deno.test("shuffleArray should handle single element arrays", () => {
  const input = [1];
  const result = shuffleArray(input);
  assertEquals(result.length, 1);
  assertEquals(result[0], 1);
});

Deno.test(
  "validateEnv should throw an error for missing required ENV keys",
  () => {
    const env = new Map<string, string>();
    setRequiredEnv(env);
    env.delete("MY_EMAIL");

    assertThrows(
      () => validateEnv(env as unknown as Deno.Env),
      Error,
      "Missing required ENV key: MY_EMAIL. Did you fill the .env file?",
    );

    env.set("MY_EMAIL", "testmail@ad.com");
    env.delete("CHROME_PATH");

    assertThrows(
      () => validateEnv(env as unknown as Deno.Env),
      Error,
      "Missing required ENV key: CHROME_PATH. Did you fill the .env file?",
    );
  },
);

Deno.test(
  "validateEnv should not throw an error if all required ENV keys are present",
  () => {
    const env = new Map<string, string>();
    setRequiredEnv(env);

    validateEnv(env as unknown as Deno.Env);
  },
);

Deno.test(
  "validateEnv should log a warning for missing optional ENV keys",
  () => {
    const env = new Map<string, string>();
    setRequiredEnv(env);

    const warnSpy = spy(logger, "warn");

    validateEnv(env as unknown as Deno.Env);

    assertSpyCalls(warnSpy, amountOfOptionalEnvKeys); // optional keys missing
    warnSpy.restore();
  },
);

Deno.test("sleepFixed should resolve after the specified time", async () => {
  const start = Date.now();
  await sleepFixed(100);
  const end = Date.now();
  assertEquals(end - start >= 100, true);
});

Deno.test(
  "sleep should resolve after the specified time with deviation",
  async () => {
    const start = Date.now();
    await sleep(100, 0.5);
    const end = Date.now();
    assertEquals(end - start >= 100, true);
    assertEquals(end - start <= 150, true);
  },
);

Deno.test(
  "sleep should resolve after a maximum of 3000ms in DRY_RUN mode",
  async () => {
    Deno.env.set("DRY_RUN", "true");
    const start = Date.now();
    await sleep(10000);
    const end = Date.now();
    assertEquals(end - start <= 3100, true); // TODO: it might be a false check. Too random.
    Deno.env.delete("DRY_RUN");
  },
);

Deno.test("Is today test", () => {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  assertEquals(isToday(today), true);
  assertEquals(isToday(yesterday), false);
});
Deno.test("Is not today test", () => {
  const oldDate = new Date("2009, March 11");
  assertEquals(isToday(oldDate), false);
});

Deno.test("Check if getPrevMidnight() returns the correct timestamp for today's midnight", () => {
  const now = new Date();
  const todayMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();

  assertEquals(getPrevMidnight(), todayMidnight);
});

Deno.test("Check if getPrevMidnight() returns a timestamp different from the midnight of yesterday", () => {
  const now = new Date();
  const prevMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  ).getTime();

  assertNotEquals(getPrevMidnight(), prevMidnight);
});

Deno.test(
  "Check if getPrevMidnight() returns a timestamp different from the midnight of March 16, 2020",
  () => {
    const oldDate = new Date("2020-03-16T00:00:00").getTime();
    assertNotEquals(getPrevMidnight(), oldDate);
  },
);

Deno.test(
  "Check if getBackXDays(0) returns the same timestamp as getPrevMidnight()",
  () => {
    assertEquals(getBackXDays(0), getPrevMidnight());
  },
);

Deno.test(
  "Check if getBackXDays(1) returns the timestamp for the previous day's midnight",
  () => {
    const now = new Date();
    const prevMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 1,
    ).getTime();

    assertEquals(getBackXDays(1), prevMidnight);
  },
);

Deno.test(
  "Check if getBackXDays(0) returns a different timestamp from the previous day's midnight",
  () => {
    const now = new Date();
    const prevMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 1,
    ).getTime();

    assertNotEquals(getBackXDays(0), prevMidnight);
  },
);

Deno.test("Should send mail today when last mail was sent yesterday", () => {
  const now = new Date();
  const prevDate = new Date(now.setDate(now.getDate() - 1));
  prevDate.setHours(0, 0, 0, 0);

  assertEquals(shouldSendMailToday(prevDate.getTime()), true);
});

Deno.test("Should not send mail today when last mail was sent today", () => {
  const now = new Date();
  const prevDate = new Date(now.setHours(0, 0, 0, 0));

  assertEquals(shouldSendMailToday(prevDate.getTime()), false);
});

Deno.test("Should send mail today when last mail was sent on March 20, 2020", () => {
  const prevDate = new Date(2020, 2, 20, 12, 0, 0, 0);

  assertEquals(shouldSendMailToday(prevDate.getTime()), true);
});

// Logger integration tests
Deno.test("log function should write to file and call console method", async () => {
  // Create a temporary directory for logs
  const testLogsPath = await Deno.makeTempDir();
  
  // Save original APP_BASE_PATH value
  const originalAppBasePath = Deno.env.get("APP_BASE_PATH");
  
  // Set APP_BASE_PATH environment variable
  Deno.env.set("APP_BASE_PATH", testLogsPath);

  // Mock console method to verify it's called
  const consoleStub = stub(console, "info");

  // Fixed date for testing
  const originalDate = Date;
  const mockDate = new Date("2023-01-01T12:00:00Z");
  globalThis.Date = class extends Date {
    constructor() {
      super();
      return mockDate;
    }
  } as unknown as typeof Date;

  try {
    // Call the log function
    log("info", "test message", 123);

    // Check if file was created in the logs subdirectory
    const expectedFilePath = join(testLogsPath, "logs", "2023-1-1.log");
    const fileExists = await Deno.stat(expectedFilePath).then(() => true).catch(
      () => false
    );
    assertEquals(fileExists, true, "Log file should have been created");

    // Check file contents
    const fileContents = await Deno.readTextFile(expectedFilePath);
    assertEquals(
      fileContents,
      "2023-01-01T12:00:00.000Z test message 123\n",
      "Log file should contain the expected message",
    );

    // Check if console method was called correctly
    assertSpyCalls(consoleStub, 1);
    assertEquals(
      consoleStub.calls[0].args,
      ["2023-01-01T12:00:00.000Z", "test message", 123],
    );
  } finally {
    // Restore mocks and env
    consoleStub.restore();
    globalThis.Date = originalDate;
    
    // Restore original APP_BASE_PATH or delete if it wasn't set
    if (originalAppBasePath !== undefined) {
      Deno.env.set("APP_BASE_PATH", originalAppBasePath);
    } else {
      Deno.env.delete("APP_BASE_PATH");
    }

    // Clean up temporary directory
    await Deno.remove(testLogsPath, { recursive: true });
  }
});

Deno.test("logger object should write to files with correct methods", async () => {
  // Create a temporary directory for logs
  const testLogsPath = await Deno.makeTempDir();
  
  // Save original APP_BASE_PATH value
  const originalAppBasePath = Deno.env.get("APP_BASE_PATH");
  
  // Set APP_BASE_PATH environment variable
  Deno.env.set("APP_BASE_PATH", testLogsPath);

  // Fixed date for testing
  const originalDate = Date;
  const mockDate = new Date("2023-01-01T12:00:00Z");
  globalThis.Date = class extends Date {
    constructor() {
      super();
      return mockDate;
    }
  } as unknown as typeof Date;

  try {
    // Test different logger methods
    logger.info("info message");
    logger.error("error message", new Error("test error"));
    logger.warn("warning", { data: 123 });

    // Check if file was created in the logs subdirectory
    const expectedFilePath = join(testLogsPath, "logs", "2023-1-1.log");
    const fileExists = await Deno.stat(expectedFilePath).then(() => true).catch(
      () => false
    );
    assertEquals(fileExists, true, "Log file should have been created");

    // Check file contents
    const fileContents = await Deno.readTextFile(expectedFilePath);

    // Verify file contains all log entries
    assert(fileContents.includes("2023-01-01T12:00:00.000Z info message"));
    assert(fileContents.includes("2023-01-01T12:00:00.000Z error message"));
    assert(fileContents.includes("2023-01-01T12:00:00.000Z warning"));
  } finally {
    // Restore original Date
    globalThis.Date = originalDate;
    
    // Restore original APP_BASE_PATH or delete if it wasn't set
    if (originalAppBasePath !== undefined) {
      Deno.env.set("APP_BASE_PATH", originalAppBasePath);
    } else {
      Deno.env.delete("APP_BASE_PATH");
    }

    // Clean up temporary directory
    await Deno.remove(testLogsPath, { recursive: true });
  }
});
