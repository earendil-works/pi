// A component test file that imports a picture (`test/component-tests.test.ts`): it runs beside files that can't be bundled.
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
// @ts-expect-error: nothing here declares what a picture is; the page's bundle gives its address.
import mark from "./mark.svg";

it("green has the picture's address", () => assert.match(mark, /\.svg$/));
