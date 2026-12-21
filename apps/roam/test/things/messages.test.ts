// The things plugin's messages: every key of its catalog has a text, and a second catalog renders instead.

import { describe, it } from "node:test";
// `/v1` first: it re-exports the things plugin's shared modules, which import it in turn (target §2).
import "@earendil-works/pi-roam/v1";
import { thingsMessages as messages } from "@earendil-works/pi-roam/v1";
import { checkCatalog } from "./catalog.ts";

describe("the things plugin's messages", () => {
	it("have a text for every key, and a second catalog renders in their place", () => {
		checkCatalog(messages);
	});
});
