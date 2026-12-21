// The session's elevations in its dock (`session-elevated.tsx`) on page stand-ins (`coding-stand-ins.tsx`), the list a
// stand-in `SessionElevations` serves: no button while the agents hold none; with some, a bolt and their count beside
// Share, the list in a popover on a desktop (each place by name, the one the reader can't see last, who gave it and
// until when, Take back where the reader holds Share there, Take back all for two or more) and in a sheet on a phone,
// which stays open as its last row goes; Take back all finishes across leaving the session and a plugin apply. The list on the real server: `test/things/session-elevations.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { applying } from "@earendil-works/chord/surfaces";
import {
	AgentElevation,
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	NO_TIME,
	ordered,
	SessionElevations,
	type Static,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { heldProbe } from "../../../test/held-probe.ts";

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	const previous = conversations;
	conversations = undefined;
	try {
		await page?.close(context);
	} finally {
		page = undefined;
		await previous?.close(context);
	}
});

type Row = Static<typeof AgentElevation>;

const WEBSHOP = ids.workspace("webshop");
const OPS = ids.workspace("ops");
const HIDDEN = ids.workspace("hidden");

/** Three elevations: at Webshop until taken back, at Ops until a time (Share at both), one at a place out of sight. */
const ROWS: readonly Row[] = [
	{ at: WEBSHOP, place: "Webshop", by: "Mario", until: NO_TIME, takeBack: true },
	{ at: HIDDEN, place: "", by: "", until: NO_TIME, takeBack: false },
	{ at: OPS, place: "Ops", by: "Anna", until: Date.UTC(2030, 0, 1, 15, 30) as Row["until"], takeBack: true },
];

/** `SessionElevations` served from `rows`, its Take back recorded and the row taken out (Ops's once `gate` opens). */
function elevations(rows: readonly Row[], gate: Promise<void> = Promise.resolve()) {
	const listed = standInRows("elevations", ordered(AgentElevation, { key: ["at"] }), rows);
	const stand: StandIn = {
		serve: (host, calls) => {
			listed.serve(host);
			host.serve(
				SessionElevations,
				(params, _principal, _admitted, self) => ({
					elevations: listed.list(self, "elevations").value,
					takeBack: async (args) => {
						calls.record({ contract: SessionElevations.name, params, method: "takeBack", args });
						if (args.workspace === OPS) await gate;
						listed.set(listed.rows.filter((row) => row.at !== args.workspace));
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
	return { stand, listed };
}

/** The session frame at `viewport`, its dock's elevations served from `rows` (Ops's Take back held at `gate`). */
async function open(viewport: Viewport, rows: readonly Row[], gate?: Promise<void>) {
	conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
	const served = elevations(rows, gate);
	page = await codingStandIns(
		{
			address: at([PI, P3, DEPLOY_FIX]),
			viewport,
			conversations: [conversations],
			serve: [sessionModels()],
			sessionElevations: served.stand,
		},
		context,
	);
	await present(`[data-coding-session='${DEPLOY_FIX}'] [data-composer]`);
	return served;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The places Take back was called for. */
const takenBack = () =>
	page!.log.calls
		.filter(({ contract, method }) => contract === SessionElevations.name && method === "takeBack")
		.map(({ args }) => (args as { workspace: string }).workspace);

describe("the session's elevations in its dock", () => {
	it("shows no button while the agents hold none", async () => {
		await open(DESKTOP, []);
		await present("[data-coding-here]");
		assert.ok(document.querySelector("[data-coding-elevated]") === null, "the dock without the bolt");
		assert.deepEqual(page!.errors, []);
	});

	it("lists them in a popover on a desktop, by place, Take back where the reader shares, and Take back all", async () => {
		await open(DESKTOP, ROWS);
		const button = await present("[data-coding-elevated='3']");
		assert.equal(button.getAttribute("aria-label"), "The agents are Admin at 3 places");
		button.click();
		await present("[data-coding-elevated-popup]");
		const rows = [...document.querySelectorAll("[data-coding-elevated-row]")].map((row) => row.textContent);
		assert.equal(rows.length, 3);
		assert.match(rows[0]!, /^Ops.*Given by Anna until /, "Ops first, by name, until its end");
		assert.match(rows[1]!, /^Webshop.*Given by Mario until taken back/, "Webshop until taken back");
		assert.match(rows[2]!, /^A place you can't see.*Until taken back/, "the one out of sight last, nameless");
		assert.ok(document.querySelector(`[data-coding-elevated-take-back='${HIDDEN}']`) === null, "no Share there");
		(await present(`[data-coding-elevated-take-back='${WEBSHOP}']`)).click();
		await waitFor(() => assert.deepEqual(takenBack(), [WEBSHOP], "Webshop taken back"));
		await waitFor(() => assert.ok(document.querySelector("[data-coding-elevated='2']"), "two left"));
		assert.ok(document.querySelector("[data-coding-elevated-take-back-all]") === null, "one left to take back");
		assert.deepEqual(page!.errors, []);
	});

	it("takes back every one the reader shares at with Take back all", async () => {
		await open(DESKTOP, ROWS);
		(await present("[data-coding-elevated='3']")).click();
		(await present("[data-coding-elevated-take-back-all]")).click();
		await waitFor(() => assert.deepEqual(takenBack().toSorted(), [OPS, WEBSHOP].toSorted(), "both taken back"));
		await waitFor(() => assert.ok(document.querySelector("[data-coding-elevated='1']"), "the one out of sight left"));
		assert.deepEqual(page!.errors, []);
	});

	// Astra, ERNDL-1551 step 4: the action kept no hold of the access, so a plugin apply after leaving the session let it
	// go between two Take backs.
	it("finishes Take back all across leaving the session and a plugin apply while its first call is out", async () => {
		const gate = Promise.withResolvers<void>();
		try {
			const { listed } = await open(DESKTOP, ROWS, gate.promise);
			const holds = heldProbe(page!.host);
			(await present("[data-coding-elevated='3']")).click();
			(await present("[data-coding-elevated-take-back-all]")).click();
			await waitFor(() => assert.deepEqual(takenBack(), [OPS]));
			page!.render(null);
			await waitFor(() => assert.ok(document.querySelector("[data-coding-elevated]") === null, "left"));
			await new Promise<void>((resolve) => setImmediate(resolve));
			await applying(page!.host, async () => {});
			const held = holds.state(SessionElevations, { workspace: DEPLOY_FIX });
			gate.resolve();
			assert.equal(held, "live", "the action keeps its access across an apply");
			await waitFor(() => assert.deepEqual(takenBack(), [OPS, WEBSHOP], "both taken back"));
			await waitFor(() =>
				assert.deepEqual(
					listed.rows.map((row) => row.at),
					[HIDDEN],
				),
			);
		} finally {
			gate.resolve();
		}
	});

	it("lists them in a sheet on a phone, kept open as its last row goes", async () => {
		await open(PHONE, [ROWS[0]!]);
		(await present("[data-coding-elevated='1']")).click();
		await present("[data-sheet-frame] [data-coding-elevated-list]");
		(await present(`[data-coding-elevated-take-back='${WEBSHOP}']`)).click();
		await waitFor(() => assert.deepEqual(takenBack(), [WEBSHOP]));
		await waitFor(() =>
			assert.equal(document.querySelectorAll("[data-coding-elevated-row]").length, 0, "no rows left"),
		);
		assert.ok(document.querySelector("[data-sheet-frame]"), "the sheet still open");
		assert.ok(document.querySelector("[data-coding-elevated]") === null, "the button gone");
		assert.deepEqual(page!.errors, []);
	});
});
