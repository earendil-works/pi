// The port forwards' Settings part (`forwards-settings.tsx`, `forward-sheet.tsx`, `open-sheet.tsx`) in a browser on the
// real server with the test carrier (`test/plugins/ports-carrier`), at the phone's and the desktop's widths, light and
// dark: the owner forwards a port of a box machine in Pi's Settings (the sheet Back closes), opens its row's sheet (its
// address with Open and Copy link, how it was opened), makes it public (its public address shows) and closes it; a
// machine whose kind carries no forwards isn't shown, one that can't forward now says why; an Admin who is no owner
// reads the forwards with nothing to press; a session's Settings lists only what its agents opened, read only.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type SessionId,
	type ThingId,
	until,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ForwardCarriers } from "@earendil-works/p4/v1/server/ports";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, ids, type PageWorld, pageWorld, SHOTS, within } from "@earendil-works/p4/v1/testing";
import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { Bare, Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { PortsKind } from "../contract.ts";

const TEST_CARRIER = fileURLToPath(new URL("../../../test/plugins/ports-carrier", import.meta.url));

/** The port forwards thing in `w`'s Pi. */
async function portsOf(w: PageWorld): Promise<ThingId> {
	const ref = await w.page.server.host.get(OneThing, { kind: PortsKind.name }, context);
	return until(ref.thing, (id) => id !== "", within("port forwards", context));
}

/** A machine of `kind` made in `w`'s Pi. */
async function machineIn(w: PageWorld, kind: KindName, name: string): Promise<MachineId> {
	const thing = await w.store((store, ctx) => store.make({ kind, workspace: w.pi, name, input: {}, by: BY }, ctx));
	// The make made a machine of that kind.
	return thing as MachineId;
}

/** Waits until `selector` matches nothing on `w`'s page. */
function gone(w: PageWorld, selector: string): Promise<void> {
	return w.page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
}

/** The test carrier. */
async function carrierOf(w: PageWorld): Promise<TestCarrier> {
	// The test carrier plugin contributes its own type.
	return (await w.page.server.host.registry(ForwardCarriers, context)).value.get(Box.name)!.value as TestCarrier;
}

describe("port forwards' Settings", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`the owner forwards a port, makes it public and closes it (${look})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE, TEST_CARRIER], as: "owner", viewport, colorScheme });
			try {
				const box = await machineIn(w, Box.name, "Build box");
				const bare = await machineIn(w, Bare.name, "Old host");
				await w.probe("settings-thing", { w: w.pi, t: await portsOf(w) });
				await w.shows(`[data-ports-machine="${box}"]`);
				assert.equal(await w.gone(`[data-ports-machine="${bare}"]`), true, "a kind carrying none isn't shown");
				await w.page.browser.click(`[data-ports-forward-port="${box}"]`);
				await w.shows("[data-ports-open-sheet]");
				await w.page.browser.type("[data-ports-port]", "5173");
				await w.page.browser.type("[data-ports-name]", "Web");
				await w.page.browser.screenshot(join(SHOTS, `ports-open-${look}.png`));
				await w.page.browser.click("[data-ports-submit]");
				await w.shows('[data-ports-forward="f1"]');
				await gone(w, "[data-ports-open-sheet]");
				await w.page.browser.click('[data-ports-forward="f1"]');
				await w.shows('[data-ports-sheet="f1"]');
				assert.equal(
					await w.page.browser.evaluate(
						`document.querySelector('[data-ports-open="owner"]')?.getAttribute("href")`,
					),
					"https://fwd--box--f1.example",
				);
				await w.shows('[data-ports-copy="owner"]');
				await w.page.browser.screenshot(join(SHOTS, `ports-sheet-${look}.png`));
				await w.page.browser.click('[data-ports-public-switch="f1"]');
				await w.shows('[data-ports-open="public"]');
				await w.page.browser.click('[data-ports-close="f1"]');
				await gone(w, '[data-ports-forward="f1"]');
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("says why a machine can't forward now, and closes the open sheet with Back", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE, TEST_CARRIER], as: "owner", viewport: LOOKS[0]!.viewport });
		try {
			const box = await machineIn(w, Box.name, "Build box");
			await w.probe("settings-thing", { w: w.pi, t: await portsOf(w) });
			await w.page.browser.click(`[data-ports-forward-port="${box}"]`);
			await w.shows("[data-ports-open-sheet]");
			await w.page.browser.back();
			await gone(w, "[data-ports-open-sheet]");
			const problem = { message: { namespace: "pi.ports", key: "noCarrier", params: [] }, details: "offline" };
			(await carrierOf(w)).setStatus(box, { kind: "unavailable", problem });
			await w.shows('[data-ports-unavailable="noCarrier"]');
			assert.equal(await w.gone(`[data-ports-forward-port="${box}"]`), true, "nothing to forward while unavailable");
		} finally {
			await w.close();
		}
	});

	it("lets an Admin who is no owner read the forwards with nothing to press", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE, TEST_CARRIER], viewport: LOOKS[0]!.viewport });
		try {
			await w.store((store, ctx) =>
				store.setRole({ workspace: w.pi, party: w.party, role: "admin", source: BY, by: BY }, ctx),
			);
			const box = await machineIn(w, Box.name, "Build box");
			await (await carrierOf(w)).open(
				box,
				{ port: 3000, opened: { kind: "person", person: w.party.person } },
				context,
			);
			await w.probe("settings-thing", { w: w.pi, t: await portsOf(w) });
			await w.shows('[data-ports-forward="f1"]');
			assert.equal(await w.gone(`[data-ports-forward-port="${box}"]`), true, "no Forward a port");
			await w.page.browser.click('[data-ports-forward="f1"]');
			await w.shows('[data-ports-sheet="f1"]');
			assert.equal(await w.gone('[data-ports-close="f1"]'), true, "no Close");
		} finally {
			await w.close();
		}
	});

	it("lists in a session's Settings only what its agents opened", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE, TEST_CARRIER], as: "owner", viewport: LOOKS[0]!.viewport });
		try {
			const box = await machineIn(w, Box.name, "Build box");
			const session = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: w.pi, name: "Deploy", input: {}, by: BY },
					ctx,
				),
			);
			const carrier = await carrierOf(w);
			const conversation = ids.conversation("1");
			// The session's id, as its make answered it.
			const agents = { kind: "agent", session: session as SessionId, conversation } as const;
			await carrier.open(box, { port: 3000, opened: agents }, context);
			await carrier.open(box, { port: 4000, opened: { kind: "person", person: w.party.person } }, context);
			await w.probe("settings-thing", { w: session, t: await portsOf(w) });
			await w.shows('[data-ports-settings="session"] [data-ports-forward="f1"]');
			assert.equal(await w.gone('[data-ports-forward="f2"]'), true, "another's forward isn't listed");
			assert.equal(await w.gone(`[data-ports-forward-port="${box}"]`), true, "read only from above");
		} finally {
			await w.close();
		}
	});
});
