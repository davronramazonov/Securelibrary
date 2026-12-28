import test from "node:test";
import assert from "node:assert/strict";
import { isValidTelegramId, parseSingleByteRange } from "./validation.js";

test("accepts valid Telegram numeric IDs", () => {
  assert.equal(isValidTelegramId("123456789"), true);
  assert.equal(isValidTelegramId("12345"), true);
  assert.equal(isValidTelegramId("12345678901234567890"), true);
});

test("rejects invalid Telegram IDs", () => {
  for (const value of ["", "1234", "123456789012345678901", "12abc", "-123456"]) {
    assert.equal(isValidTelegramId(value), false, value);
  }
});

test("parses normal, open-ended and suffix byte ranges", () => {
  assert.deepEqual(parseSingleByteRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(parseSingleByteRange("bytes=10-", 100), { start: 10, end: 99 });
  assert.deepEqual(parseSingleByteRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(parseSingleByteRange("bytes=90-200", 100), { start: 90, end: 99 });
});

test("rejects malformed and unsatisfiable byte ranges", () => {
  for (const value of ["bytes=1-2,4-5", "bytes=-0", "bytes=100-", "bytes=8-3", "items=0-1", "bytes=-"]) {
    assert.equal(parseSingleByteRange(value, 100), null, value);
  }
  assert.equal(parseSingleByteRange("bytes=0-1", 0), null);
});
