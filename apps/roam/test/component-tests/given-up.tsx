// A case given up while its file loads in a new page takes nothing of that from the cases after it
// (`test/component-tests.test.ts`): the file loads for seconds here, the second case's limit ends in the middle.
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";

await new Promise((resolve) => setTimeout(resolve, 4000));

it("red takes the page with it", () => assert.fail("the next case needs a new page"));
it("red given up as its file loads", { timeout: 3500 }, () => new Promise(() => {}));
it("green after it", () => {});
it("red after it", () => assert.fail("after it"));
