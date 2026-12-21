// The agents' `open` card (`open-card.tsx`) on page stand-ins: the thing is located as the reader where it lives, Open
// going there, for a reader let in there; a guest of the session with no role where the thing lives (it comes down to
// the session from above) sees it from the session instead, its card and an Open that goes to it there, from the call's
// details while it is live and from its arguments once its script settled; a thing hidden in the session (a row a Hide holder sees, no way in) whose home
// denies the reader shows "Not available", with no Open; a failure at home (its place's hold, or its Locate there)
// says its words, with no fallback to the session. A thing in another session, and the owner's hidden case read
// at its home: `plugins/coding/test/session-things.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	Locate,
	type ThingId,
	ThingPlace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { OPEN_CARD } from "../open-card.tsx";
import { OPEN_TOOL } from "../open-shown.ts";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const session = ids.session("deploy-fix");
const plan = ids.thing("plan");
const shelved = ids.thing("shelved");

/**
 * Kim is a guest of the session alone: inert at Pi and p3, where Plan lives (coming down to the session) and Shelved
 * (hidden on its way down: Kim holds Hide, so its row shows).
 */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	ticks: "inert",
	children: [
		{
			workspace: p3,
			kind: ids.kind("pi.coding.project"),
			name: "p3",
			things: [
				{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"] },
				{ thing: shelved, kind: DocumentKind.name, name: "Shelved", ticks: ["read"], hidden: true },
			],
			children: [{ workspace: session, kind: ids.kind("pi.sessions.session"), name: "Deploy fix", ticks: [] }],
		},
	],
};

/** Anna, present at p3 and the session, where Kim is a guest. */
const OWNED: StandInPlace = {
	...TREE,
	children: TREE.children!.map((place) => ({ ...place, ticks: [] })),
};

/** `ThingPlace` as the World answers the reader: `places`' workspace for a thing there, denied for every other. */
function thingPlace(places: ReadonlyMap<ThingId, WorkspaceId>): StandIn {
	return {
		serve: (host) =>
			host.serve(
				ThingPlace,
				({ thing }, _principal, _admitted, self) => ({ workspace: standInValue(places.get(thing)!).watch(self) }),
				{
					admit: ({ thing }) =>
						constant(places.has(thing) ? allow({}) : deny("test: no role where the thing lives")),
				},
			),
	};
}

/**
 * A done `open` of Plan for Anna: with its live details, or (settled in a script) its arguments alone. The
 * details name Plan's home as entries written by an earlier `open` do: the card reads none of it.
 */
function call(details: boolean, thing: ThingId = plan): ToolCall {
	return {
		name: OPEN_TOOL,
		toolCall: "c1",
		args: { kind: "object", value: { thing } },
		status: "done",
		session,
		...(details ? { details: { thing, workspace: p3, to: { person: ids.person("anna"), name: "Anna" } } } : {}),
		output: "",
		images: [],
		diagnostics: [],
	};
}

describe("the open card", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	for (const details of [true, false])
		it(`shows a thing coming down to the session to its guest, Open going to it there (${details ? "live" : "settled"})`, async () => {
			page = await opened();
			const Result = OPEN_CARD.result!;
			page.render(<Result call={call(details)} inline={false} />);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-things-shown], [data-things-shown-unavailable]") !== null),
			);
			const card = document.querySelector(`[data-things-shown="${plan}"]`);
			assert.ok(card !== null, "the card, not Not available");
			assert.ok(card.textContent?.startsWith("Plan") === true, card.textContent ?? "");
			assert.ok(card.textContent?.includes("shown") === false, "no label beside the name");
			const open = card.querySelector<HTMLAnchorElement>("a[href]")?.getAttribute("href") ?? "";
			assert.ok(open.startsWith(`/at/w/${session}/t/${plan}`), open);
			assert.deepEqual(page.errors, []);
		});

	it("shows a thing to a reader let in where it lives from there, Open going to it there", async () => {
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna" },
				tree: OWNED,
				builtIns: ["things", "transcript", "preferences"],
				serve: [thingPlace(new Map([[plan, p3]]))],
			},
			context,
		);
		const Result = OPEN_CARD.result!;
		page.render(<Result call={call(false)} inline={false} />);
		await waitFor(() => assert.ok(document.querySelector(`[data-things-shown="${plan}"]`) !== null));
		const open =
			document.querySelector<HTMLAnchorElement>(`[data-things-shown="${plan}"] a[href]`)?.getAttribute("href") ?? "";
		assert.ok(open.startsWith(`/at/w/${p3}/t/${plan}`), open);
		assert.deepEqual(page.errors, []);
	});

	it("shows a thing hidden in the session, whose home denies the reader, as not available, with no Open", async () => {
		page = await opened();
		const Result = OPEN_CARD.result!;
		page.render(<Result call={call(false, shelved)} inline={false} />);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-things-shown], [data-things-shown-unavailable]") !== null),
		);
		assert.ok(document.querySelector("[data-things-shown-unavailable]") !== null, "Not available, not the card");
		assert.ok(document.querySelector("[data-things-shown-open]") === null, "no Open");
		assert.deepEqual(page.errors, []);
	});

	// Astra, milestone 3: a failure at home fell through to the session as though refused.
	for (const [what, fail] of [
		["its place's hold", (page: PageStandIns) => page.behavior.failHolds(ThingPlace, "test hold down")],
		["its home's Locate", (page: PageStandIns) => failLocateAt(page, p3)],
	] as const) {
		it(`says ${what} failing in its words, never the session's card`, async () => {
			page = await pageStandIns(
				{
					as: { person: ids.person("kim"), name: "Kim" },
					tree: TREE,
					builtIns: ["things", "transcript", "preferences"],
					serve: [thingPlace(new Map([[plan, p3]]))],
					allowWarnings: "a hold the test breaks is reported",
				},
				context,
			);
			fail(page);
			const Result = OPEN_CARD.result!;
			page.render(<Result call={call(false)} inline={false} />);
			await waitFor(() =>
				assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /test hold down/),
			);
			assert.ok(document.querySelector("[data-things-shown]") === null, "no card from the session");
		});
	}

	/** Kim's page over `TREE`, `ThingPlace` denying her. */
	function opened(): Promise<PageStandIns> {
		return pageStandIns(
			{
				as: { person: ids.person("kim"), name: "Kim" },
				tree: TREE,
				builtIns: ["things", "transcript", "preferences"],
				serve: [thingPlace(new Map())],
			},
			context,
		);
	}
});

/**
 * Fails `page`'s holds of `Locate` at `workspace` only ("test hold down"). The stand-ins' `behavior.failHolds` fails a
 * contract everywhere; this case needs the session's `Locate` to stay open, so that falling through to the session
 * (the rule broken) answers its row, not failed.
 */
function failLocateAt(page: PageStandIns, workspace: WorkspaceId): void {
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			const params = args[1] as { readonly workspace?: string };
			if (args[0].name === Locate.name && params.workspace === workspace) throw new Error("test hold down");
			return hold(...args);
		},
	});
}
