// A component test file that imports a picture (`test/component-tests.test.ts`): it runs beside files that can't be bundled.
// And its document names an icon, without which the browser's own request for one makes each server build the page.
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
// @ts-expect-error: nothing here declares what a picture is; the page's bundle gives its address.
import mark from "./mark.svg";

it("green has the picture's address", () => assert.match(mark, /\.svg$/));
it("green has an icon that asks the server for nothing", () =>
	assert.equal(document.querySelector("link[rel=icon]")?.getAttribute("href"), "data:,"));
