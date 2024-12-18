import { assertEquals } from "jsr:@std/assert";
import { escapeXpathStr, shuffleArray } from "./utils.ts";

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
