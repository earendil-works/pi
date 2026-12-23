// Where a thing opened in a session's area is seen from (`thing-place.ts`) in a page: from its own place
// (`ThingPlace`) where the reader's `Locate` there gives a usable row; else from the session where a usable row lets
// them in there (asked only then), a thing coming down from a place where they have no role (a guest of the session);
// unavailable where neither does; a failure at home (its place's hold, or its Locate there) is failed, with no
// fallback. A row hidden in the session is no usable one: what a Hide holder would get were it
// shown. The owner's case, hidden in the session and read at its home: `session-things.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	Locate,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingPlace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Tree, worldPage } from "../../../test/world-page.tsx";
import { useThingPlace } from "../thing-place.ts";

/** The world's places and things: Team > the session Deploy fix, with Plan in Team; Secret in Other beside Team. */
type World = {
	readonly session: SessionId;
	readonly other: WorkspaceId;
	readonly plan: ThingId;
	readonly secret: ThingId;
};

/** The page of an Editor of Deploy fix, a guest there (in no place above it), and what `more` gives her beside. */
async function guest(more: (at: Tree & World) => Promise<void> = async () => {}, expectErrors?: string) {
	return worldPage(
		{ as: "outsider", builtIns: [], ...(expectErrors === undefined ? {} : { expectErrors }) },
		async (at) => {
			const session = sessionOf(await at.place("Deploy fix", at.team, SessionWorkspace));
			await at.role(session, "editor");
			const other = await at.place("Other", at.pi);
			const plan = await at.thing(DocumentKind, "Plan");
			const world = { session, other, plan, secret: await at.thing(DocumentKind, "Secret", other) };
			await more({ ...at, ...world });
			return { address: "/", ...world };
		},
	);
}

/** Shows where `thing` is seen from in `session`. */
function Placed({ session, thing }: { readonly session: SessionId; readonly thing: ThingId }) {
	const placed = useThingPlace(session, thing);
	return <p data-placed={placed.kind === "ready" ? placed.workspace : placed.kind} />;
}

/** What `Placed` shows for `thing` once it settled. */
async function placed(page: ComponentPage, session: SessionId, thing: ThingId): Promise<string> {
	page.render(<Placed key={thing} session={session} thing={thing} />);
	await waitFor(() => assert.ok(!["", "loading"].includes(shown()), shown()));
	return shown();
}

const shown = () => document.querySelector<HTMLElement>("[data-placed]")?.dataset.placed ?? "";

describe("where a thing in a session's area is seen from", () => {
	it("sees a thing from its place where the reader is let in there, not from the session it comes down to", async () => {
		const { page, session, plan } = await guest(({ team, role }) => role(team, "viewer"));
		assert.equal(await placed(page, session, plan), page.team);
	});

	it("sees a thing coming down to the session from the session, though its place denies the guest", async () => {
		const { page, session, plan } = await guest();
		assert.equal(await placed(page, session, plan), session);
	});

	it("sees a thing the session doesn't have from its own place, where the reader is let in", async () => {
		const { page, session, secret, other } = await guest(({ other, role }) => role(other, "viewer"));
		assert.equal(await placed(page, session, secret), other);
	});

	it("denies a thing neither the session nor its place lets the reader in on", async () => {
		const { page, session, secret } = await guest();
		assert.equal(await placed(page, session, secret), "unavailable");
	});

	it("denies a thing hidden in the session whose place denies the reader", async () => {
		// Hidden in Deploy fix, where its Editor still sees its row, to show it again.
		const { page, session, plan } = await guest(async ({ things, session, plan }) => {
			await things.setSwitch({ workspace: session, item: { kind: "thing", thing: plan }, shown: false });
		});
		assert.equal(await placed(page, session, plan), "unavailable");
	});

	// Astra, milestone 3: a failure at home fell through to the session as though refused (the fallback is for a
	// refusal or an unusable row only).
	for (const [what, fail] of [
		["its place's hold", (page: ComponentPage) => page.calls.refuseHolds(ThingPlace, "test hold down")],
		["its home's Locate", (page: ComponentPage) => failLocateAt(page, page.team)],
	] as const) {
		it(`answers ${what} failing as failed, never the session's row`, async () => {
			const { page, session, plan } = await guest(
				({ team, role }) => role(team, "viewer"),
				"a hold the test breaks is reported",
			);
			fail(page);
			assert.equal(await placed(page, session, plan), "failed");
		});
	}
});

/**
 * Fails `page`'s holds of `Locate` at `workspace` only ("test hold down"). `page.calls.refuseHolds` refuses a
 * contract everywhere; this case needs the session's `Locate` to stay open, so that falling through to the session
 * (the rule broken) answers its row, not failed.
 */
function failLocateAt(page: ComponentPage, workspace: WorkspaceId): void {
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			const params = args[1] as { readonly workspace?: string };
			if (args[0].name === Locate.name && params.workspace === workspace) throw new Error("test hold down");
			return hold(...args);
		},
	});
}
