// Share's parties (ERNDL-1503 step 3, review rounds 1 and 2: Astra 7 and should 3) on page stand-ins
// (`things-stand-ins.tsx`: the things probe's `share` and `share-thing`), as the things layer lists them: a party whose
// row opens nothing (a guest of one thing) has no Open in its sheet, and a link's newcomer it opens nothing for is a
// row that is no button; a party's sheet offers an agents' plugin role on an agents' row only (both widths). In a
// browser (`share-names.test.ts`): which party opens, as the World decides it, and what a place offers live
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs, type LinkRow } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import agentKitWeb from "../../../test/plugins/agent-kit/web.tsx";
import { sheetOf } from "./share-page.ts";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const plan = ids.thing("plan", DocumentKind);
const guest = ids.person("guest");
const kim = { kind: "person", person: ids.person("kim") } as const;
const agents = { kind: "agent", session: ids.session("chat") } as const;
const OPERATOR = "roam-test-agent-kit.operator";

/** The reader Anna's row in Team: an Admin there. */
const ANNAS = shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null);

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Pi > Team, where Anna holds Share, with `team`'s parts. */
function tree(team: Partial<StandInPlace>): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		children: [{ workspace: TEAM, kind: PLACE, name: "Team", ticks: ["move", "rename", "hide", "share"], ...team }],
	};
}

/** Opens party `key`'s sheet from its row. */
async function openParty(key: string): Promise<void> {
	await page!.user.click(await present(`[data-things-share] [data-things-share-row="${key}"]`));
	await present(sheetOf(key));
}

/** Closes the open sheet with Escape. */
async function close(selector: string): Promise<void> {
	await page!.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector(selector) === null, "closed"));
}

describe("Share's parties on stand-ins (desktop)", () => {
	it("opens nothing for a party no page of here admits: a guest of one thing, a link's newcomer to one thing (Astra 7)", async () => {
		const row = { ...shareRow({ kind: "person", person: guest }, "Guest", "viewer", null), opens: false };
		const invite = "i1" as LinkRow["invite"];
		const link = {
			invite,
			note: "",
			role: "viewer",
			target: { thing: plan, name: "Plan" },
			uses: "unlimited",
			used: 1,
			group: null,
			expiresAt: (Date.now() + 3_600_000) as EpochMs,
			by: { kind: "person", person: ANNA, name: "Anna" },
			people: [{ person: guest, name: "Guest", opens: false, goes: true }],
		} as const;
		page = await thingsProbe(
			"share-thing",
			{ t: plan },
			{
				tree: tree({
					people: [ANNAS],
					invites: [link],
					things: [
						{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"], shares: true, people: [row] },
					],
				}),
				kinds: [DocumentKind],
				viewport: DESKTOP,
			},
		);
		const key = row.partyKey;
		await openParty(key);
		await present(`${sheetOf(key)} [data-things-why-line="${key}"]`);
		assert.ok(
			document.querySelector(`[data-things-party-open="${key}"]`) === null,
			"a guest of one thing opens no page",
		);
		await close(sheetOf(key));
		await page.user.click(await present(`[data-things-link="${invite}"]`));
		const newcomer = await present(`[data-things-link-sheet="${invite}"] [data-things-link-person="${guest}"]`);
		assert.equal(newcomer.tagName, "DIV", "a link's newcomer to one thing opens nothing");
	});
});

for (const viewport of [DESKTOP, PHONE])
	describe(`Share's plugin roles on stand-ins (${viewport.phone ? "phone" : "desktop"})`, () => {
		it("offers an agents' plugin role on an agents' row only (Astra should 3)", async () => {
			const agentsRow = shareRow(agents, "Chat's agents", "participant", null);
			const kimRow = shareRow(kim, "Kim", "editor", null);
			page = await thingsProbe(
				"share",
				{},
				{
					tree: tree({
						people: [ANNAS, agentsRow, kimRow],
						roles: {
							people: [],
							agents: [
								{ name: OPERATOR, label: { namespace: "roam-test-agent-kit", key: "operator", params: [] } },
							],
						},
					}),
					// The agent kit's page facet: its role's words.
					facets: [{ name: "agent-kit", facet: agentKitWeb }],
					viewport,
				},
			);
			const operator = `[data-things-party-extra="${OPERATOR}"]`;
			await openParty(agentsRow.partyKey);
			await present(sheetOf(agentsRow.partyKey));
			await waitFor(() => assert.ok(document.querySelector(operator) !== null, "the agents' Operator offered"));
			await close(sheetOf(agentsRow.partyKey));
			await openParty(kimRow.partyKey);
			await present(`${sheetOf(kimRow.partyKey)} [data-things-party-role="${kimRow.partyKey}"]`);
			assert.ok(document.querySelector(operator) === null, "no agents' role on a person's row");
		});
	});
