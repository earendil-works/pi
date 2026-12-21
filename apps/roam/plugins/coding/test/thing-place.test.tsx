// Where a thing opened in a session's area is seen from (`thing-place.ts`) on page stand-ins: from its own place
// (`ThingPlace`) where the reader's `Locate` there gives a usable row; else from the session where a usable row lets
// them in there (asked only then), a thing coming down from a place where they have no role (a guest of the session);
// unavailable where neither does; a failure at home (its place's hold, or its Locate there) is failed, with no
// fallback. A row hidden in the session is no usable one: what a Hide holder would get were it
// shown. The owner's case, hidden in the session and read at its home, needs the World: `session-things.test.ts`.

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
import { waitFor } from "@testing-library/dom";
import { useThingPlace } from "../thing-place.ts";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const session = ids.session("deploy-fix");
const other = ids.workspace("other");
const plan = ids.thing("plan");
const secret = ids.thing("secret");
const shelved = ids.thing("shelved");

/**
 * Kim is a guest of Deploy fix alone: inert at Pi and p3, where Plan lives (coming down to the session) and Shelved
 * (hidden on its way down: Kim holds Hide, so its row shows); present at Other, where Secret lives.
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
		{
			workspace: other,
			kind: ids.kind("pi.coding.project"),
			name: "Other",
			ticks: [],
			things: [{ thing: secret, kind: DocumentKind.name, name: "Secret", ticks: ["read"] }],
		},
	],
};

/** `ThingPlace` as the World answers Kim: `places`' workspace for a thing there, denied for every other. */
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

/** Shows where `thing` is seen from in Deploy fix. */
function Placed({ thing }: { readonly thing: ThingId }) {
	const placed = useThingPlace(session, thing);
	return <p data-placed={placed.kind === "ready" ? placed.workspace : placed.kind} />;
}

describe("where a thing in a session's area is seen from", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/**
	 * What `Placed` shows for `thing` once it settled, over `tree` (Kim's by default), `ThingPlace` answering from
	 * `places` (on a page of its own).
	 */
	async function placed(
		thing: ThingId,
		places: ReadonlyMap<ThingId, WorkspaceId>,
		tree: StandInPlace = TREE,
	): Promise<string> {
		await page?.close(context);
		page = await pageStandIns(
			{ as: { person: ids.person("kim"), name: "Kim" }, tree, serve: [thingPlace(places)] },
			context,
		);
		page.render(<Placed thing={thing} />);
		let shown = "";
		await waitFor(() => {
			shown = document.querySelector<HTMLElement>("[data-placed]")?.dataset.placed ?? "";
			assert.ok(shown !== "" && shown !== "loading", shown);
		});
		assert.deepEqual(page.errors, []);
		return shown;
	}

	it("sees a thing from its place where the reader is let in there, not from the session it comes down to", async () => {
		const owned: StandInPlace = { ...TREE, children: TREE.children!.map((place) => ({ ...place, ticks: [] })) };
		assert.equal(await placed(plan, new Map([[plan, p3]]), owned), p3);
	});

	it("sees a thing coming down to the session from the session, though its place denies the guest", async () => {
		assert.equal(await placed(plan, new Map()), session);
	});

	it("sees a thing the session doesn't have from its own place, where the reader is let in", async () => {
		assert.equal(await placed(secret, new Map([[secret, other]])), other);
	});

	it("denies a thing neither the session nor its place lets the reader in on", async () => {
		assert.equal(await placed(secret, new Map()), "unavailable");
	});

	it("denies a thing hidden in the session whose place denies the reader, or names a place they aren't let in at", async () => {
		assert.equal(await placed(shelved, new Map()), "unavailable", "its place denies");
		assert.equal(await placed(shelved, new Map([[shelved, p3]])), "unavailable", "no usable row at its place");
	});

	// Astra, milestone 3: a failure at home fell through to the session as though refused (the fallback is for a
	// refusal or an unusable row only).
	for (const [what, fail] of [
		["its place's hold", (page: PageStandIns) => page.behavior.failHolds(ThingPlace, "test hold down")],
		["its home's Locate", (page: PageStandIns) => failLocateAt(page, p3)],
	] as const) {
		it(`answers ${what} failing as failed, never the session's row`, async () => {
			page = await pageStandIns(
				{
					as: { person: ids.person("kim"), name: "Kim" },
					tree: TREE,
					serve: [thingPlace(new Map([[plan, p3]]))],
					allowWarnings: "a hold the test breaks is reported",
				},
				context,
			);
			fail(page);
			page.render(<Placed thing={plan} />);
			await waitFor(() =>
				assert.equal(document.querySelector<HTMLElement>("[data-placed]")?.dataset.placed, "failed"),
			);
		});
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
