// Share and its invite sheet for every page person (`share-rows.tsx`, `invite-dialog.tsx`; testing.md "A fast test": a
// run for each role where its assertions differ): every reader present sees every party, the owner's row marked; a Share holder makes a
// link with no note (the newcomer names themself); as the owner, an Editor and a guest, one run each. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, owner as machineOwner } from "@earendil-works/pi-roam/v1/testing";
import { EVERY_ROLE, onPages } from "../../../test/page-tools.ts";
import { makeLink, openInvite, reads } from "./share-page.ts";

describe("Share on every page", { skip: BROWSER_SKIP }, () => {
	onPages("share", EVERY_ROLE, async (w, role) => {
		const leo = `person/${await w.person("Leo")}`;
		await w.probe("share");
		// Every reader present sees every row (anyone with a role sees the people list), the owners' marked.
		await w.shows(`[data-things-share] [data-things-share-row="${leo}"]`);
		const owner = `person/${(await machineOwner(w.page.server, context)).person}`;
		await reads(w, owner, "Owner · from Global");
		if (role !== "owner" && role !== "admin") {
			assert.ok(await w.gone("[data-things-invite-open]"));
			return;
		}
		await openInvite(w);
		// No note: the newcomer names themself.
		await makeLink(w);
	});
});
