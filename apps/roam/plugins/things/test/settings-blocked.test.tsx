// A thing device policy holds back (target §4, "Device policy") in a page (`things-page.tsx`: the things probe; an MCP
// server of Pi and an AGENTS.md files thing of Team, the administrator's `pi.json` a real one), at both widths: a manager
// isn't let in on it, so its Settings face is the bare one, its line saying why (not allowed by device policy, being
// checked, not applied here), and its row on Pi's face offers Delete. The phone sheet repeats the reason beside the
// action. Nothing gives an organization's policy yet, so its words are read from the line alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useMessageText } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { beginChange } from "../../../test/things/config.node.ts";
import { blockedLine, type RowBlock } from "../thing-row-sheet.tsx";
import { FACE } from "./share-selectors.ts";
import { present, thingsPage } from "./things-page.tsx";

/** An address nothing answers at. */
const url = "http://127.0.0.1:9/mcp";

/** The device policy: no MCP server at `url`, and the AGENTS.md files as set here. */
const POLICY = {
	kinds: {
		[McpServerKind.name]: { deny: [{ url }] },
		[AgentsFilesKind.name]: {
			value: { serverGlobal: true, machineGlobal: true, workingFolder: true },
			lock: true,
		},
	},
};

/**
 * Docs' Settings face at Pi, an MCP server there, for an Editor of Pi (Rename, Move, Hide), once the policy is in force;
 * Team has AGENTS.md files of its own, which the policy's lock holds back.
 */
const opened = async (viewport: Viewport) => {
	const made = await thingsPage({ as: "outsider", viewport }, async ({ pi, thing, role }) => {
		await role(pi, "editor");
		const docs = await thing(McpServerKind, "Docs", pi, { transport: { kind: "http", url } });
		const files = await thing(AgentsFilesKind, "AGENTS.md files");
		await devicePolicy("pi.json", POLICY);
		return { probe: "settings-thing", w: pi, params: { t: docs }, docs, files };
	});
	await waitFor(() => assert.deepEqual(line(), { reason: "notAllowed", text: "Not allowed by device policy" }));
	return made;
};

/** The blocked line: its reason and words. */
const line = () => {
	const found = document.querySelector("[data-things-blocked-line]");
	return found === null
		? undefined
		: { reason: found.getAttribute("data-things-blocked-line"), text: found.textContent };
};

/** A block's words. */
function Words({ block }: { readonly block: RowBlock }) {
	return <p data-testid="words">{useMessageText()(blockedLine(block))}</p>;
}

describe("a blocked thing", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`says on its Settings face why device policy holds it back (${form})`, async () => {
			const { page, go, docs, files } = await opened(viewport);
			await beginChange(docs);
			await waitFor(() => assert.deepEqual(line(), { reason: "checking", text: "Being checked" }));
			await go({ probe: "settings-thing", w: page.team, params: { t: files } });
			await waitFor(() =>
				assert.deepEqual(line(), { reason: "locked", text: "Not applied here: set by device policy" }),
			);
		});

		it(`offers Delete on the row and explains the policy (${form})`, async () => {
			const { page, go, docs } = await opened(viewport);
			await go({ probe: "settings", w: page.pi });
			// Its kind's one thing: its row stands alone on Pi's face, no group to unfold.
			const actions = viewport.phone ? `[data-things-thing-sheet="${docs}"]` : `[data-things-row-menu="${docs}"]`;
			await page.user.click(await present(`${FACE} [data-things-row-more="${docs}"]`));
			await present(`${actions} [data-things-row-delete="${docs}"]`);
			if (!viewport.phone) {
				assert.equal(document.querySelector(actions)?.textContent, "SettingsDelete…", "no reason in the menu");
				await go({ probe: "settings-thing", w: page.pi, params: { t: docs } });
			}
			const note = await present(viewport.phone ? actions : '[data-things-manage-note="blocked"]');
			assert.match(note.textContent ?? "", /Not allowed by device policy/);
		});
	}

	it("words an organization's policy as its own", async () => {
		const page = await componentPage({ builtIns: ["things"] });
		page.render(<Words block={{ reason: "notAllowed", by: "organization" }} />);
		assert.equal((await page.screen.findByTestId("words")).textContent, "Not allowed by your organization's policy");
	});
});
