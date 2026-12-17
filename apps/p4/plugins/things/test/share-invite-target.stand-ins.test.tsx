// A thing's Invite in Share (`invite-dialog.tsx`; ERNDL-1503 step 3) on page stand-ins (`things-stand-ins.tsx`: the
// things probe's `share` and `share-thing`), each link's preview (`InvitePreview`) the case's, held per target: a
// thing's Invite asks its preview for that thing alone, none while the targets load; a chosen target that leaves the
// list holds the link and its preview until the person chooses again, never the whole place in its stead; a thing
// shared without being let in on is its own Invite's target, by name (the desktop's run). At both widths but the last.
// In a browser (`share-invite-target.test.ts`): the Share-only thing's phone run, on the World's answer (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	AgentsThing,
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	InviteAgents,
	InvitePreview,
	ordered,
	PreviewedThing,
	type ThingId,
} from "@earendil-works/p4/v1";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	type StandIn,
	type StandInPlace,
	type StandInThing,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { KitKind } from "../../../test/plugins/agent-kit/contract.ts";
import agentKitWeb from "../../../test/plugins/agent-kit/web.tsx";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const one = ids.thing("one", DocumentKind);
const other = ids.thing("other", DocumentKind);
const kit = ids.thing("kit", KitKind);

/** An invite's preview's things in its order: by thing. */
const PreviewedThingOrder = ordered(PreviewedThing, { key: ["thing"] });

/** The documents plugin's page facet (a document's ticks' words), and the registries it and they contribute to. */
const DOCUMENTS = ["markdown-documents", "mentions", "transcript", "preferences"];

/** The invite sheet's To choices (`PickSheet`). */
const TARGETS = `[data-things-pick-sheet="target"]`;

/** A document in Team the reader may read and share. */
const doc = (thing: ThingId, name: string): StandInThing => ({
	thing,
	kind: DocumentKind.name,
	name,
	ticks: ["read"],
	shares: true,
});

/** Pi > Team, where Anna is an Admin with Share, holding `things`; Pi holding `inPi`. */
function tree(things: readonly StandInThing[], inPi: readonly StandInThing[] = []): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		things: inPi,
		children: [
			{
				workspace: TEAM,
				kind: PLACE,
				name: "Team",
				ticks: ["move", "rename", "hide", "share"],
				people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null)],
				things,
			},
		],
	};
}

/**
 * Each link's preview: the place's (its things One and Other), or the one thing's alone; the place's own agents working
 * on nothing (no session).
 */
function previews(): StandIn {
	const place = standInRows("preview-place", PreviewedThingOrder, [
		{ thing: one, ticks: ["read"] },
		{ thing: other, ticks: ["read"] },
	]);
	const alone = standInRows("preview-one", PreviewedThingOrder, [{ thing: one, ticks: ["read"] }]);
	const working = standInRows("invite-agents", ordered(AgentsThing, { key: ["thing"] }), []);
	return {
		serve: (host) => {
			place.serve(host);
			alone.serve(host);
			working.serve(host);
			host.serve(
				InviteAgents,
				(_params, _principal, _admitted, self) => ({ agents: working.list(self, "agents").value }),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				InvitePreview,
				({ thing }, _principal, _admitted, self) => ({
					things: (thing === "" ? place : alone).list(self, "things").value,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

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

/** The invite sheet as it stands: its To, whether Make is offered, how many lines its preview draws. */
const sheet = () => ({
	to: document.querySelector("[data-things-invite-target]")?.lastElementChild?.textContent,
	canMake: document.querySelector<HTMLButtonElement>("[data-things-invite-go]")?.disabled === false,
	lines: document.querySelectorAll("[data-things-invite-preview-line]").length,
});

/** Chooses `thing` (`""`: this place) as the invite's To, in its sheet, and waits until that sheet is gone. */
async function chooseTarget(thing: string): Promise<void> {
	await page!.user.click(await present("[data-things-invite-target]"));
	await page!.user.click(await present(`${TARGETS} [data-things-pick="${thing}"]`));
	await waitFor(() => assert.ok(document.querySelector(TARGETS) === null, "chosen"));
}

for (const viewport of [DESKTOP, PHONE])
	describe(`a thing's Invite in Share on stand-ins (${viewport.phone ? "phone" : "desktop"})`, () => {
		// Astra, step 3 round 3: a thing's Invite asks no preview while its target is loading (it would be this place's).
		it("asks a thing's Invite preview for that thing alone, none while the targets load", async () => {
			page = await thingsProbe(
				"share-thing",
				{ t: one },
				{
					tree: tree([doc(one, "One"), doc(other, "Other")]),
					kinds: [DocumentKind],
					builtIns: DOCUMENTS,
					serve: [previews()],
					viewport,
				},
			);
			await page.user.click(await present("[data-things-share-actions] [data-things-invite-open]"));
			await page.user.click(await present('[data-things-invite-preview-fold="folded"]'));
			await waitFor(() => assert.deepEqual([sheet().to, sheet().lines], ["One", 1]));
			const asked = page.frames.holds().filter(({ contract }) => contract === "pi.things.invite-preview");
			assert.deepEqual(
				asked.map(({ params }) => (params.includes(one) ? "One" : "this place")),
				["One"],
				"previews asked: One's alone",
			);
		});

		// Astra, step 3 round 3 (item 34): a link without a target goes to the whole place, so a target that leaves the
		// list (here removed) holds the link until the person chooses again.
		it("holds the invite when its chosen thing leaves the list, until the person chooses again", async () => {
			page = await thingsProbe(
				"share",
				{},
				{
					tree: tree([doc(one, "One"), doc(other, "Other")]),
					kinds: [DocumentKind],
					builtIns: DOCUMENTS,
					serve: [previews()],
					viewport,
				},
			);
			await page.user.click(await present("[data-things-share-actions] [data-things-invite-open]"));
			await page.user.click(await present('[data-things-invite-preview-fold="folded"]'));
			// This place's preview first: a line for each of its things.
			await present(`[data-things-invite-preview-line="${one}"]`);
			await present(`[data-things-invite-preview-line="${other}"]`);
			await chooseTarget(one);
			await waitFor(() => assert.deepEqual([sheet().to, sheet().lines], ["One", 1]));
			// One removed from Team.
			page.behavior.setThings(TEAM, [doc(other, "Other")]);
			await present(`[data-things-invite-target-gone="${one}"]`);
			assert.deepEqual(
				sheet(),
				{ to: "Not available any more", canMake: false, lines: 0 },
				"the gone target holds the link and its preview",
			);
			await chooseTarget("");
			await present(`[data-things-invite-preview-line="${other}"]`);
			await waitFor(() => assert.ok(sheet().canMake, "Make offered"));
			assert.equal(sheet().to, "This place", "chosen again: this place, by the person");
			assert.ok(document.querySelector("[data-things-invite-target-gone]") === null, "no gone target");
		});
	});

describe("a thing's Invite in Share on stand-ins (desktop)", () => {
	// Astra, step 3 round 2 (item 29): a thing shared without being let in on is its own Invite's target, named.
	it("offers a Share-only thing as the target of its own Invite, by name", async () => {
		page = await thingsProbe(
			"share-thing",
			{ t: kit },
			{
				tree: tree([], [{ thing: kit, kind: KitKind.name, name: "Kit", ticks: [], shares: true }]),
				kinds: [KitKind],
				facets: [{ name: "agent-kit", facet: agentKitWeb }],
				serve: [previews()],
				viewport: DESKTOP,
			},
		);
		await page.user.click(await present("[data-things-share-actions] [data-things-invite-open]"));
		// Once the targets are in: Kit, by name (never "Not available any more").
		await waitFor(() => assert.ok(![undefined, "Loading…"].includes(sheet().to ?? undefined), "targets in"));
		assert.equal(sheet().to, "Kit", "the Share-only thing is its own target, by name");
		await page.user.click(await present("[data-things-invite-target]"));
		await present(`${TARGETS} [data-things-pick="${kit}"]`);
	});
});
