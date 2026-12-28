import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { validateTelegramInitData } from "./telegram-auth.js";

const token = "test-bot-token";

function makeInitData(userId = 123456789, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: "AAExample",
    user: JSON.stringify({ id: userId, first_name: "Test", username: "test_user" }),
  });
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

test("accepts correctly signed, fresh Telegram initData", () => {
  const user = validateTelegramInitData(makeInitData(), token);
  assert.equal(user.id, 123456789);
  assert.equal(user.username, "test_user");
});

test("rejects tampered Telegram initData", () => {
  const data = makeInitData().replace("test_user", "attacker");
  assert.throws(() => validateTelegramInitData(data, token));
});

test("rejects expired Telegram initData", () => {
  const oldDate = Math.floor(Date.now() / 1000) - 7200;
  assert.throws(() => validateTelegramInitData(makeInitData(123456789, oldDate), token), /Expired/);
});

test("rejects missing authentication data or bot token", () => {
  assert.throws(() => validateTelegramInitData("", token));
  assert.throws(() => validateTelegramInitData(makeInitData(), ""));
});
