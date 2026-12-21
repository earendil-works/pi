// The sign-in plugin's messages: every key of its catalog has a text, and a second catalog renders instead.

import { it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

it("has a text for every key, and a second catalog renders in its place", () => {
	checkCatalog(messages);
});
