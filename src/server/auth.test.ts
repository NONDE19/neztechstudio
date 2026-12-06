import assert from "node:assert/strict";
import test from "node:test";
import { validateAuthPassword, verifyPassword } from "./auth.ts";

test("requires a sufficiently long workspace password", () => {
  assert.throws(() => validateAuthPassword(undefined), /at least 11 characters/);
  assert.throws(() => validateAuthPassword("1234567890"), /at least 11 characters/);
  assert.doesNotThrow(() => validateAuthPassword("12345678901"));
});

test("compares login passwords without accepting a different value", () => {
  assert.equal(verifyPassword("same-password", "same-password"), true);
  assert.equal(verifyPassword("wrong-password", "same-password"), false);
});
