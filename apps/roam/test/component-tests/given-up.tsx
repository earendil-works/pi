// A case's limit counts its own code alone (`test/component-tests.test.ts`): this file takes seconds to load, in each
// case's page, and the limits are shorter.
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";

await new Promise((resolve) => setTimeout(resolve, 1500));

it("red with a new server for the next", () => assert.fail("no more here"));
it("green within its limit, its page opening for longer", { timeout: 1000 }, () => {});
it("red over its limit", { timeout: 1000 }, () => new Promise(() => {}));
it("green after it", () => {});
