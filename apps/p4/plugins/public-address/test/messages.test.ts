// The public address plugin's catalog: every key worded, every function a text (`checkCatalog`).

import { it } from "node:test";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

it("words every message", () => {
	checkCatalog(messages);
});
