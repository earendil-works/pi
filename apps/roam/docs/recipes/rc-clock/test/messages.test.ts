// The clock plugin's texts: every key has a text.
import { it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { checkCatalog } from "../../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

it("has every text", () => checkCatalog(messages));
