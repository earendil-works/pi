// The secrets plugin's messages: every key has a text, and another catalog renders in its place.

import { describe, it } from "node:test";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

describe("the secrets plugin's messages", () => {
	it("have a text for every key, and a second catalog renders in their place", () => {
		checkCatalog(messages);
	});
});
