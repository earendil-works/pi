// A kept thing's Settings (target §8 "Kept things") in a page (`things-page.tsx`: the things probe; MCP servers the mcp
// plugin keeps from this Pi's and its administrator's `mcp.json`), at both widths: its face in Pi with Rename and no Move
// or Delete, though the reader holds Move there, and the lock line saying where it is set, worded by its layer (this Pi's
// file, the machine's administrator); its row offering Rename and no Move or Delete, the phone sheet repeating the line;
// a bare row (device policy lets nobody in on it) offers no ⋯ at all, not to who shares it. A kind's Settings part (the MCP server's) gets
// `kept`, and follows a change of its layer in place.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { piFile } from "../../../test/things/config.node.ts";
import { FACE } from "./share-selectors.ts";
import { absent, gone, present, thingsPage } from "./things-page.tsx";

/** An address nothing answers at. */
const url = "http://127.0.0.1:9/mcp";

/** An `mcp.json` with the servers named `names`. */
const mcpJson = (...names: readonly string[]) => ({
	mcpServers: Object.fromEntries(names.map((name) => [name, { url: `${url}/${name}` }])),
});

/**
 * The probe `probe` at Pi for an Admin there (Rename, Move, Hide, Share), on the servers kept from `layer`'s `mcp.json`:
 * Linear, the thing shown, and Docs; with Plain, one that nobody keeps.
 */
const opened = (probe: string, layer: "pi" | "admin", viewport: Viewport) =>
	thingsPage(
		{ as: "outsider", viewport, builtIns: ["mcp", "auth", "transcript", "mentions", "preferences"] },
		async ({ pi, things, thing, role }) => {
			const plain = await thing(McpServerKind, "Plain", pi, { transport: { kind: "http", url } });
			await (layer === "pi" ? piFile : devicePolicy)("mcp.json", mcpJson("Linear", "Docs"));
			const kept = await waitFor(async () => {
				const servers = (await things.placesIn(pi)).filter(({ kind }) => kind === McpServerKind.name);
				assert.equal(servers.length, 3, "both kept");
				return Object.fromEntries(servers.map(({ name, thing }) => [name, thing])) as Record<string, ThingId>;
			});
			await role(pi, "admin");
			const linear = kept.Linear!;
			return { probe, w: pi, params: { t: linear }, linear, docs: kept.Docs!, plain };
		},
	);

/** The kept line: its layer and words. */
const line = () => {
	const found = document.querySelector('[data-things-manage-note="kept"][data-things-kept-line]');
	return found === null ? undefined : { layer: found.getAttribute("data-things-kept-line"), text: found.textContent };
};

describe("a kept thing's Settings", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`has Rename and no Move or Delete, its line saying this Pi's file sets it (${form})`, async () => {
			await opened("settings-thing", "pi", viewport);
			await present("[data-things-head] [data-things-rename-open]");
			await waitFor(() =>
				assert.deepEqual(line(), {
					layer: "pi",
					text: "Set in this Pi's mcp.json. Edit the file to change or remove it.",
				}),
			);
			for (const none of ["[data-things-delete]", "[data-things-move-open]"]) assert.ok(absent(none), `no ${none}`);
		});

		it(`words its line by the machine's administrator's file (${form})`, async () => {
			await opened("settings-thing", "admin", viewport);
			await waitFor(() =>
				assert.deepEqual(line(), { layer: "admin", text: "Set by this machine's administrator in mcp.json." }),
			);
			for (const none of ["[data-things-delete]", "[data-things-move-open]"]) assert.ok(absent(none), `no ${none}`);
		});

		it(`offers Rename and no Move or Delete on its row, and no ⋯ on a bare row (${form})`, async () => {
			const { page, linear, docs } = await opened("settings", "pi", viewport);
			await page.user.click(await present(`${FACE} [data-things-kind-group="${McpServerKind.name}"]`));
			const actions = viewport.phone
				? `[data-things-thing-sheet="${linear}"]`
				: `[data-things-row-menu="${linear}"]`;
			await page.user.click(await present(`${FACE} [data-things-row-more="${linear}"]`));
			await present(`${actions} [data-things-row-rename="${linear}"]`);
			for (const none of ["[data-things-row-move]", "[data-things-row-delete]"])
				assert.ok(absent(`${actions} ${none}`), `no ${none}`);
			const text = document.querySelector(actions)?.textContent ?? "";
			const note = /Set in this Pi's mcp\.json\. Edit the file to change or remove it\./;
			if (viewport.phone) assert.match(text, note, "the sheet repeats the note");
			else assert.doesNotMatch(text, note, "the quick menu shows only actions");
			// The bare row: a manager's Move is no action on a kept thing, so it has no ⋯.
			await present(`${FACE} [data-things-row-more="${docs}"]`);
			await devicePolicy("pi.json", {
				kinds: { [McpServerKind.name]: { deny: [{ url: `${url}/Docs` }] } },
			});
			await gone(`${FACE} [data-things-row-more="${docs}"]`);
			assert.ok(!absent(`${FACE} [data-things-kind-item="${docs}"]`), "the bare row, without a ⋯");
		});

		it(`gives its kind's Settings part \`kept\`, which follows its layer in place (${form})`, async () => {
			const { page, go, plain } = await opened("settings-thing", "pi", viewport);
			const part = await present("[data-mcp-kept]");
			assert.equal(part.getAttribute("data-mcp-kept"), "pi");
			// The administrator's file lists it too: the stronger layer keeps it from then on.
			await devicePolicy("mcp.json", mcpJson("Linear"));
			await waitFor(() => assert.equal(part.getAttribute("data-mcp-kept"), "admin"));
			assert.ok(document.querySelector("[data-mcp-kept]") === part, "the same part, changed in place");
			await go({ probe: "settings-thing", w: page.pi, params: { t: plain } });
			await present("[data-mcp-alias]");
			assert.ok(absent("[data-mcp-kept]"), "nobody keeps this one");
		});
	}
});
