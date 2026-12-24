// The second file of `must-fail-a.tsx`'s page: the same titles, other outcomes.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

it("green twin", () => {});
it("red twin", () => assert.fail("the other file's"));
describe("a suite", () => {
	it("red has its hooks", () => assert.fail("the other file's"));
	it("green after one that hung", () => {});
});
it("red last", () => assert.fail("the other file's last"));
