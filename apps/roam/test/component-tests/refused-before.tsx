// A file the page refuses to register (`test/component-tests.test.ts`).
import { before, it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";

before(() => {});
it("red though it would pass", () => {});
