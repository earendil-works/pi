// The tally plugin's texts: every key has a text, and a second catalog renders in its place.
import { it } from "node:test";
import "@earendil-works/p4/v1";
import { checkCatalog } from "../../../../plugins/things/test/catalog.ts";
import { messages } from "../messages.ts";

it("has every text", () => checkCatalog(messages));
