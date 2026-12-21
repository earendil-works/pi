// The environments plugin's messages: every key of its catalog has a text, and a second catalog renders instead.

import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

describe("the environments plugin's messages", () => {
	it("have a text for every key, and a second catalog renders in their place", () => {
		checkCatalog(messages);
	});
});
