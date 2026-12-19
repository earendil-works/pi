// A place's own access on the coding app's screens (`access.ts`, `rail-access.tsx`, `session-here.tsx`), at the
// phone's width (400 px) and a desktop's (1300 px), on the coding world (Pi > p3 > Deploy fix, Loose ends at Pi) with
// Ann an Editor of p3, Team infra (a group) and Kim given roles in Deploy fix, and a Private session, Secret, in p3 with
// Kim in it. The rail marks p3 and Deploy fix with people (shared there) and Secret with a lock, Loose ends nothing.
// Deploy fix's chip: nobody here, "2 with access"; Kim and Ann here (Ann from p3, not the session's), "Ann, Kim".
// Secret's: a lock, "Kim". The labels keep the access counts.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type P4Principal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionPresence, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport, within } from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly phone: boolean }[] = [
	{ name: "400", viewport: PHONE, phone: true },
	{ name: "1300", viewport: DESKTOP, phone: false },
];

/** The world's people and places beyond the coding world's: Ann at p3, Kim and Team infra in Deploy fix, Secret. */
type Cast = {
	readonly ann: Extract<P4Principal, { kind: "person" }>;
	readonly kim: Extract<P4Principal, { kind: "person" }>;
	readonly secret: SessionId;
};

/** Writes the cast into `w` (see `Cast`). */
async function cast(w: CodingWorld): Promise<Cast> {
	return w.store(async (store, ctx) => {
		const role = (workspace: WorkspaceId, party: Parameters<typeof store.setRole>[0]["party"], rung: "editor") =>
			store.setRole({ workspace, party, role: rung, source: BY, by: BY }, ctx);
		const ann = await store.createPerson({ name: "Ann", madeBy: BY }, ctx);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, ctx);
		const team = await store.makeGroup({ name: "Team infra", managedBy: { kind: "people" } }, ctx);
		await role(w.p3, { kind: "person", person: ann }, "editor");
		await role(w.deployFix, { kind: "person", person: kim }, "editor");
		await role(w.deployFix, { kind: "group", group: team }, "editor");
		const secret = sessionOf(
			await store.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: w.p3, name: "Secret", input: {}, by: BY },
				ctx,
			),
		);
		await store.setPrivate({ workspace: secret, private: true }, ctx);
		await role(secret, { kind: "person", person: kim }, "editor");
		return {
			ann: { kind: "person", person: ann, name: "Ann" },
			kim: { kind: "person", person: kim, name: "Kim" },
			secret,
		} as const;
	});
}

/** A tab of `principal`'s on session `session`: a host linked to the page's server holding its presence, live. */
async function tab(w: CodingWorld, principal: P4Principal, session: SessionId) {
	const [toServer, fromClient] = memoryLinkPair();
	const page = createHost<P4Principal>({ onError: () => {} });
	w.page.server.host.accept(fromClient, { principal }, context);
	page.connect(toServer, { principal: { kind: "server" } }, context);
	await page.load([], context);
	const presence = page.hold(SessionPresence, { session }, context);
	await until(presence.state, (state) => state.kind === "live", within("the presence", context));
	return page;
}

/** The chip's label (`null`: not shown). */
const label = (w: CodingWorld) =>
	w.page.browser.evaluate<string | null>(
		`document.querySelector("[data-coding-here]")?.getAttribute("aria-label") ?? null`,
	);

/** The rail's access marks by row name. */
const marks = (w: CodingWorld) =>
	w.page.browser.evaluate<Record<string, string>>(
		`Object.fromEntries([...document.querySelectorAll("[data-coding-row]")].flatMap((row) => {
			const mark = row.querySelector("[data-coding-access]");
			return mark === null ? [] : [[row.querySelector("[data-coding-row-name]").textContent,
				mark.dataset.codingAccess + ": " + mark.getAttribute("aria-label")]];
		}))`,
	);

/** Once the composer shows in the session's dock. */
const COMPOSER = `document.querySelector("[data-coding-session] [data-main-foot] [data-composer]") !== null`;

for (const { name, viewport, phone } of LOOKS) {
	describe(`a place's own access at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("marks the rail, and says in the chip who is here and whom the session is shared with", async () => {
			const w = await codingWorld(viewport, "light", "owner");
			const tabs: ReturnType<typeof createHost<P4Principal>>[] = [];
			try {
				const { browser } = w.page;
				const { ann, kim, secret } = await cast(w);
				await browser.call("Emulation.setEmulatedMedia", {
					features: [{ name: "prefers-reduced-motion", value: "reduce" }],
				});
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(COMPOSER);
				// The invitation may already be visible while the session's own access count loads.
				await browser.wait(`document.querySelector('[data-coding-here-granted="2"]')`);
				// Nobody here: the session is shared with Kim and Team infra.
				assert.equal(await label(w), "Shared with 2 people or groups");
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-coding-here]").textContent`),
					"2 with access",
				);
				await browser.settled("[data-coding-session]");
				await browser.screenshot(join(SHOTS, `access-shared-${name}.png`));
				// Kim (given access here) and Ann (from p3) come in.
				tabs.push(await tab(w, kim, w.deployFix), await tab(w, ann, w.deployFix));
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "2"`);
				assert.equal(await label(w), "Ann and Kim are here · Shared with 2 people or groups");
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-coding-here]").textContent`),
					"Ann, Kim",
				);
				await browser.settled("[data-coding-session]");
				await browser.screenshot(join(SHOTS, `access-here-${name}.png`));
				// The rail: on a phone in its drawer.
				if (phone) {
					await browser.click("[data-coding-rail-open]");
					await browser.settled("[data-coding-drawer]");
					await browser.wait(`document.querySelector('[data-coding-row="${w.p3}"]')?.checkVisibility() === true`);
				}
				await browser.wait(`document.querySelectorAll("[data-coding-access]").length === 3`);
				assert.deepEqual(await marks(w), {
					p3: "shared: Shared with 1 person or group",
					"Deploy fix": "shared: Shared with 2 people or groups",
					Secret: "private: Private · Shared with 1 person or group",
				});
				await browser.settled("[data-coding-row]");
				await browser.screenshot(join(SHOTS, `access-rail-${name}.png`));
				if (phone) await browser.back();
				// Secret: Private, Kim given access and here.
				tabs.push(await tab(w, kim, secret));
				await w.page.open(pathTo([w.pi, w.p3, secret]));
				await browser.wait(COMPOSER);
				await browser.wait(`document.querySelector('[data-coding-here="1"][data-coding-here-granted="1"]')`);
				assert.equal(await label(w), "Private · Kim is here · Shared with 1 person or group");
				assert.ok(
					await browser.evaluate(`document.querySelector('[data-coding-here-glyph="lock"]')?.checkVisibility()`),
				);
				assert.equal(await browser.evaluate(`document.querySelector("[data-coding-here]").textContent`), "Kim");
				await browser.settled("[data-coding-session]");
				await browser.screenshot(join(SHOTS, `access-private-${name}.png`));
				assert.deepEqual(browser.errors, []);
			} finally {
				await Promise.all(tabs.map((each) => each.close(context)));
				await w.close();
			}
		});
	});
}
