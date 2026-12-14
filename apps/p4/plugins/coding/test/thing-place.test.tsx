// Where a thing opened in a session's area is seen from (`thing-place.ts`) on page stand-ins: from the session where
// the reader is let in on it there, a thing coming down from a place where they have no role (a guest of the session)
// included; else from its own place (`ThingPlace`, asked only then); denied where neither lets them in.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	type ThingId,
	ThingPlace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useThingPlace } from "../thing-place.ts";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const session = ids.session("deploy-fix");
const other = ids.workspace("other");
const plan = ids.thing("plan");
const secret = ids.thing("secret");

/** Kim is a guest of Deploy fix alone: inert at Pi and p3, where Plan lives (coming down to the session). */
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
			things: [{ thing: plan, kind: NotesKind.name, name: "Plan", ticks: ["read"] }],
			children: [{ workspace: session, kind: ids.kind("pi.sessions.session"), name: "Deploy fix", ticks: [] }],
		},
		{
			workspace: other,
			kind: ids.kind("pi.coding.project"),
			name: "Other",
			things: [{ thing: secret, kind: NotesKind.name, name: "Secret", ticks: ["read"] }],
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

	/** What `Placed` shows for `thing` once it settled, `ThingPlace` answering from `places`. */
	async function placed(thing: ThingId, places: ReadonlyMap<ThingId, WorkspaceId>): Promise<string> {
		page = await pageStandIns(
			{ as: { person: ids.person("kim"), name: "Kim" }, tree: TREE, serve: [thingPlace(places)] },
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

	it("sees a thing coming down to the session from the session, though its place denies the guest", async () => {
		assert.equal(await placed(plan, new Map()), session);
	});

	it("sees a thing the session doesn't have from its own place, where the reader is let in", async () => {
		assert.equal(await placed(secret, new Map([[secret, other]])), other);
	});

	it("denies a thing neither the session nor its place lets the reader in on", async () => {
		assert.equal(await placed(secret, new Map()), "denied");
	});
});
