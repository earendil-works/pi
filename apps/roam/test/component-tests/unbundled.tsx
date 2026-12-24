// A file that reaches code only Node has (`test/component-tests.test.ts`), beside one that doesn't.
import { readFileSync } from "node:fs";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";

it("red with Node's code in the page", () => void readFileSync("/"));
