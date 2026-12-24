// A file the page refuses to register (`test/component-tests.test.ts`).
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";

describe("a suite", { concurrency: true }, () => {});
it("red though it would pass", () => {});
