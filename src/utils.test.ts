import { assertEquals, assertThrows } from "jsr:@std/assert";
import { assertSpyCalls, spy } from "@std/testing/mock";
import {
  escapeXpathStr,
  logger,
  shuffleArray,
  sleep,
  sleepFixed,
  validateEnv,
} from "./utils.ts";
import { EnvSchema } from "./types.ts";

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
