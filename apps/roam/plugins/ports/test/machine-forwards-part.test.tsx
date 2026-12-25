// A machine's port forwards in its Settings (`machine-forwards-part.tsx`, `forward-sheet.tsx`, `open-sheet.tsx`) in a page,
// over a build box in Pi whose forwards the test carrier keeps (`test/plugins/ports-carrier`): the forwards live by port
// under their heading, and one whose forwards can't be read keeps the section and says why (it dropped out without a
// word); shown and changed also where the place disables the port forward tools, to whoever sees the machine. At
// a desktop's width: the owner forwards a port (the open sheet's call), opens its row's sheet (its address with Open and
// Copy link), makes it public (its public address shows) and closes it, each through its call; a machine whose kind carries
// no forwards shows nothing; one that can't forward now says why and offers no Forward a port, the open sheet closed by
// Back; an Admin who is no owner reads the forwards with nothing to press; with remote access off, the owner of a Pi signed
// in to Radius (a stand-in's) gets Radius's offer of it (turning it on in place) instead of the link to Global → Radius.
// In the whole page (`web.test.ts`): the owner's forward at a phone's width, and a session's Settings listing what its
// agents opened (ERNDL-1768).
// roam-test: plugins test/plugins/ports-carrier
// roam-test: server test/radius-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOf, type MessageData, PluginError, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { RadiusAccount, messages as radius } from "@earendil-works/pi-roam/v1/radius";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Bare, Box } from "../../../test/plugins/ports-carrier/contract.ts";
import { radiusSignedIn } from "../../../test/radius-case.node.ts";
import { BY, gone, absent as none, present, worldPage } from "../../../test/world-page.tsx";
import { type Forward, type ForwardStatus, ForwardsOn, type PortsId, PortsKind } from "../contract.ts";
import { MachineForwardsPart } from "../machine-forwards-part.tsx";
import { forward, setStatus } from "./boxes.node.ts";

/** The page: the parts of a build box and of an old host, a machine whose kind carries no forwards. */
type Opened = {
	readonly page: ComponentPage;
	readonly box: MachineId;
	readonly bare: MachineId;
	readonly account: ThingId;
	/** The port forward tools, in effect everywhere below Pi, and the place the parts are at. */
	readonly ports: PortsId;
	readonly at: WorkspaceId;
	/** The forward of port 5173 the box had, named Web, private; its id "" where none was asked for. */
	readonly web: Forward;
	/** The page's calls on port forwards and on Radius since `from`, each its method and arguments. */
	called(from?: number): readonly { readonly method: string; readonly args: unknown }[];
};

/**
 * The parts at Team for the machine's owner, or for Anna, another owner or an Admin of Pi who is no owner; the box forwards port 5173 where
 * `forwards` says so, as the session's agents' where the part is a session's (`session`).
 */
async function opened({
	reader = "owner",
	forwards = false,
	session = false,
	readOnly = false,
	refused,
}: {
	/** The machine's owner; another owner; an Admin of Pi. */
	readonly reader?: "owner" | "second" | "admin";
	readonly forwards?: boolean;
	readonly session?: boolean;
	/** The Settings are shown from below where the machine lives. */
	readonly readOnly?: boolean;
	/** The words the box's forwards can't be read with. */
	readonly refused?: string;
} = {}): Promise<Opened> {
	const { page, at, ...world } = await worldPage(
		{
			as: reader === "owner" ? "owner" : "outsider",
			builtIns: ["things", "environments", "transcript", "preferences", "mentions", "ports", "radius"],
		},
		async ({ pi, team, person, things, thing, place, role }) => {
			const seeded = await things.placesIn(pi);
			const idIn = <T,>(of: (place: (typeof seeded)[number]) => T | undefined) =>
				seeded.map(of).find((id) => id !== undefined)!;
			const box = (await thing(Box, "Build box", pi)) as MachineId;
			const bare = (await thing(Bare, "Old host", pi)) as MachineId;
			if (reader === "admin") await role(pi, "admin");
			if (reader === "second") await things.setOwner({ person, owner: true });
			const workspace = session ? await place("Deploy fix", pi, SessionWorkspace) : team;
			// The box and the old host alone: This device is hidden here.
			const device = idIn((place) => idOf(ThisDevice, place));
			await things.setSwitch({ workspace, item: { kind: "thing", thing: device }, shown: false });
			const by = session
				? ({ kind: "agent", session: ids.session(workspace), conversation: ids.conversation("1") } as const)
				: ({ kind: "person", person } as const);
			const web = forwards
				? await forward(box, { port: 5173, name: "Web", opened: by })
				: ({ forward: "" } as Forward);
			return {
				box,
				bare,
				web,
				account: idIn((place) => idOf(RadiusAccount, place)),
				ports: idIn((place) => idOf(PortsKind, place)),
				at: workspace,
			};
		},
	);
	if (refused !== undefined) page.calls.refuseHolds(ForwardsOn, refused);
	page.render(
		<>
			<MachineForwardsPart machine={world.box} readOnly={readOnly} workspace={at} />
			<MachineForwardsPart machine={world.bare} readOnly={readOnly} workspace={at} />
		</>,
	);
	const called = (from = 0) =>
		page.calls.log
			.filter(({ contract }) => contract === ForwardsOn.name || contract === RadiusAccount.name)
			.slice(from)
			.map(({ method, args }) => ({ method, args: args[0] }));
	return { page, called, at, ...world };
}

/** Gives the page's person `role` at Pi. */
const roleAtPi = ({ things, pi, person }: ComponentPage, role: "admin" | "viewer") =>
	things.setRole({ workspace: pi, party: { kind: "person", person }, role, source: BY, by: BY });

const row = (web: Forward) => `[data-ports-forward="${web.forward}"]`;

/** A box that can't forward now, as `message` and `details` say. */
const unavailable = (message: MessageData, details: string): ForwardStatus => ({
	kind: "unavailable",
	problem: { message, details },
});

describe("a machine's port forwards in its Settings", () => {
	it("lists the machine's forwards under their heading", async () => {
		const { box, web } = await opened({ forwards: true });
		await present(row(web));
		assert.ok(
			document.querySelector(`[data-ports-machine="${box}"]`)?.textContent?.startsWith("Port forwards"),
			"under their heading",
		);
	});

	// Page audit round 2 (auth-small-1 P7): a failed `ForwardsOn` dropped the machine's section, heading and all.
	it("keeps the section and says why when the forwards can't be read", async () => {
		const { box } = await opened({ refused: "the carrier can't be reached" });
		await present(`[data-ports-machine="${box}"] [data-error-line]`);
		assert.ok(
			document.querySelector(`[data-ports-machine="${box}"]`)?.textContent?.startsWith("Port forwards"),
			"under their heading",
		);
	});

	it("shows and changes them where the port forward tools are disabled: those are the agents'", async () => {
		const { page, box, web, ports, at } = await opened({ forwards: true });
		await present(row(web));
		await page.things.setSwitch({ workspace: at, item: { kind: "thing", thing: ports }, shown: false });
		await page.loaded();
		await page.user.click(await present(row(web)));
		await page.user.click(await present(`[data-ports-close="${web.forward}"]`));
		await gone(row(web));
		await present(`[data-ports-forward-port="${box}"]`);
	});

	it("shows them to whoever sees the machine, whatever their role on the port forward tools", async () => {
		const { page, box, web, ports } = await opened({ reader: "admin", forwards: true });
		await roleAtPi(page, "viewer");
		const party = { kind: "person", person: page.person } as const;
		const shutOut = (thing: ThingId) =>
			page.things.setRole({ workspace: page.pi, thing, party, role: "none", source: BY, by: BY });
		await shutOut(ports);
		await page.loaded();
		await present(row(web));
		await shutOut(box);
		await gone(`[data-ports-machine="${box}"]`);
	});

	it("lists every forward of a machine that lives in the session, each to close: no other page shows them", async () => {
		const { page, box, web } = await opened({ forwards: true, session: true });
		const other = await forward(box, { port: 8080, name: "Shop", opened: { kind: "person", person: page.person } });
		await present(row(web));
		await page.loaded();
		assert.ok(!none(row(other)), "a person's forward is listed too");
		assert.ok(
			!document.querySelector(`[data-ports-machine="${box}"]`)?.textContent?.includes("this session's agents"),
			"the note doesn't say some are left out",
		);
		await page.user.click(await present(row(other)));
		await page.user.click(await present(`[data-ports-close="${other.forward}"]`));
		await gone(row(other));
	});

	it("lists only what the session's agents opened where the machine comes from above", async () => {
		const { page, box, web } = await opened({ forwards: true, session: true, readOnly: true });
		const other = await forward(box, { port: 8080, name: "Shop", opened: { kind: "person", person: page.person } });
		await present(row(web));
		await page.loaded();
		assert.ok(none(row(other)), "a person's forward isn't the session's");
		assert.match(document.querySelector(`[data-ports-machine="${box}"]`)!.textContent!, /this session's agents/);
	});

	it("offers the owner nothing to change where the machine's Settings are read only", async () => {
		const { page, box, web } = await opened({ forwards: true, readOnly: true });
		await page.user.click(await present(row(web)));
		await present("[data-ports-public-switch][data-disabled]");
		assert.ok(none("[data-ports-close]") && none(`[data-ports-forward-port="${box}"]`), "nothing to press");
	});
});

describe("a machine's port forwards in its Settings (desktop)", () => {
	it("the owner forwards a port, makes it public and closes it", async () => {
		const { page, box, bare, called } = await opened();
		await page.user.click(await present(`[data-ports-forward-port="${box}"]`));
		assert.ok(none(`[data-ports-machine="${bare}"]`), "a kind carrying none shows nothing");
		await page.user.type(await present("[data-ports-port]"), "5173");
		await page.user.type(await present("[data-ports-name]"), "Web");
		await page.user.click(await present("[data-ports-submit]"));
		await gone("[data-ports-open-sheet]");
		assert.deepEqual(called(), [{ method: "open", args: { port: 5173, public: false, name: "Web" } }]);
		const listed = await present("[data-ports-forward]");
		const web = listed.dataset.portsForward!;
		await page.user.click(listed);
		await present(`[data-ports-sheet="${web}"]`);
		assert.equal(
			document.querySelector('[data-ports-open="owner"]')?.getAttribute("href"),
			`https://fwd--box--${web}.example`,
			"its address to open",
		);
		await present('[data-ports-copy="owner"]');
		assert.ok(none('[data-ports-open="public"]'), "no public address yet");
		await page.user.click(await present(`[data-ports-public-switch="${web}"]`));
		await present('[data-ports-open="public"]');
		assert.deepEqual(called(1), [{ method: "setPublic", args: { forward: web, public: true } }]);
		await page.user.click(await present(`[data-ports-close="${web}"]`));
		await gone(`[data-ports-forward="${web}"]`);
		assert.deepEqual(called(2), [{ method: "close", args: { forward: web } }]);
	});

	it("says why a machine can't forward now, and closes the open sheet with Back", async () => {
		const { page, box } = await opened();
		await page.user.click(await present(`[data-ports-forward-port="${box}"]`));
		await present("[data-ports-open-sheet]");
		history.back();
		await gone("[data-ports-open-sheet]");
		await setStatus(box, unavailable({ namespace: "pi.ports", key: "noCarrier", params: [] }, "offline"));
		await present('[data-ports-unavailable="noCarrier"]');
		assert.ok(none(`[data-ports-forward-port="${box}"]`), "nothing to forward while unavailable");
	});

	it("links only setup problems to Global while the account is visible, without hiding existing forwards", async () => {
		const { page, box, web, account } = await opened({ reader: "admin", forwards: true });
		/** Whether Anna sees the Radius account, an Admin's alone. */
		const seesAccount = (sees: boolean) => roleAtPi(page, sees ? "admin" : "viewer");
		for (const key of ["forwardsSignedOut", "forwardsRemoteOff"] as const) {
			await setStatus(box, unavailable(radius.message(key), "setup"));
			await present(`[data-ports-unavailable="${key}"]`);
			const link = await present("[data-ports-unavailable] a[data-ports-setup]");
			assert.equal(link.getAttribute("href"), `/at/w/${page.pi}/t/${account}/settings`);
			assert.ok(link.closest("li") === null, "setup is inline with the explanation, not a forward row");
			await gone("[data-ports-details-toggle]");
		}
		await seesAccount(false);
		await gone("[data-ports-setup]");
		await present(row(web));
		await seesAccount(true);
		await present("[data-ports-setup]");
		await setStatus(box, unavailable(radius.message("forwardsFailed"), "offline"));
		await gone("[data-ports-setup]");
		assert.ok(none("[data-ports-details]"));
		const details = await present("[data-ports-details-toggle]");
		assert.equal(details.textContent, "Details");
		await page.user.click(details);
		assert.equal((await present("[data-ports-details]")).textContent, "offline");
		await page.user.click(await page.screen.findByRole("button", { name: "Copy details" }));
		await waitFor(async () => assert.equal(await navigator.clipboard.readText(), "offline"));
		await setStatus(box, unavailable(radius.message("forwardsFailed"), ""));
		await gone("[data-ports-details-toggle]");
		await present('[data-ports-unavailable="forwardsFailed"]');
		await setStatus(box, { kind: "ready" });
		await gone("[data-ports-unavailable]");
	});

	it("gives the owner Radius's offer for remote access off instead of the link, turning it on in place", async () => {
		const { page, box, called } = await opened();
		await radiusSignedIn();
		await setStatus(box, unavailable(radius.message("forwardsRemoteOff"), "setup"));
		await present('[data-ports-unavailable="forwardsRemoteOff"]');
		const turnOn = await present("[data-radius-remote-on]");
		assert.ok(none("[data-ports-setup]"), "no link beside the offer");
		await page.user.click(turnOn);
		await waitFor(() => assert.equal(called().length, 1));
		assert.deepEqual(called(), [{ method: "setRemote", args: { on: true } }]);
		await gone("[data-radius-remote-on]");
	});

	it("drops the session sheet on narrowing and keeps a pending write and refusal through folding Details", async () => {
		const { page, web, called } = await opened({ forwards: true, session: true });
		const write = page.calls.hold(ForwardsOn, "setPublic");
		await page.user.click(await present(row(web)));
		await present("[data-ports-sheet]");
		await page.setViewport(PHONE);
		const details = await present(`${row(web)}[aria-expanded]`);
		await gone("[data-ports-sheet], [data-ports-inline]");
		await page.user.click(details);
		await page.user.click(await present("[data-ports-public-switch]"));
		await present("[data-ports-public-switch][data-disabled]");
		await page.user.click(details);
		await gone("[data-ports-inline]");
		await page.user.click(details);
		await present("[data-ports-public-switch][data-disabled]");
		await present("[data-ports-close][disabled]");
		assert.equal(called().length, 1);
		write.refuse(refusal("noForward", ""));
		await present("[data-ports-inline] [data-error-line]");
		await page.user.click(details);
		await gone("[data-ports-inline]");
		await page.user.click(details);
		await present("[data-ports-inline] [data-error-line]");
		await page.setViewport(DESKTOP);
		await present(`${row(web)}:not([aria-expanded])`);
		await gone("[data-ports-sheet], [data-ports-inline]");
	});

	it("ends a draft if the machine stops forwarding", async () => {
		const { page, box } = await opened();
		await page.user.click(await present("[data-ports-forward-port]"));
		await present("[data-ports-open-sheet]");
		await setStatus(box, { kind: "none" });
		await gone("[data-ports-open-sheet], [data-ports-machine]");
		await setStatus(box, { kind: "ready" });
		await present("[data-ports-forward-port]");
		assert.ok(none("[data-ports-open-sheet]"), "the draft gone for good");
	});

	it("retains all three creation fields on refusal and retries only on submit", async () => {
		const { page, called } = await opened();
		page.calls.refuse(ForwardsOn, "open", refusal("forwardsFailed", "offline"));
		await page.user.click(await present("[data-ports-forward-port]"));
		await page.user.type(await present("[data-ports-port]"), "5173");
		await page.user.type(await present("[data-ports-name]"), "Web");
		await page.user.click(await present("[data-ports-open-public]"));
		assert.deepEqual(called(), []);
		await page.user.click(await present("[data-ports-submit]"));
		await present("[data-ports-open-sheet] [data-error-line]");
		await page.user.click(await present("[data-ports-submit]"));
		await gone("[data-ports-open-sheet]");
		const request = { method: "open", args: { port: 5173, name: "Web", public: true } };
		assert.deepEqual(called(), [request, request]);
	});

	it("removes management live when the owner loses Use on the machine", async () => {
		const { page, web } = await opened({ reader: "second", forwards: true });
		await page.user.click(await present(row(web)));
		await present("[data-ports-close]");
		// An owner may use every machine: who loses Use on one is no owner any more, a Viewer here.
		await page.setRole("viewer");
		await page.things.setOwner({ person: page.person, owner: false });
		await gone("[data-ports-close], [data-ports-forward-port]");
		await present("[data-ports-public-switch][data-disabled]");
		await present("[data-ports-copy]");
	});

	it("keeps the saved access during a public switch refusal and lets the owner retry", async () => {
		const { page, web } = await opened({ forwards: true });
		const first = page.calls.hold(ForwardsOn, "setPublic");
		await page.user.click(await present(row(web)));
		const toggle = await present("[data-ports-public-switch]");
		await page.user.click(toggle);
		await present("[data-ports-public-switch][data-disabled]");
		assert.equal(toggle.getAttribute("aria-checked"), "false");
		first.refuse(refusal("noForward", ""));
		await present("[data-ports-sheet] [data-error-line]");
		assert.equal(toggle.getAttribute("aria-checked"), "false");
		await page.user.click(toggle);
		await present('[data-ports-public-switch][aria-checked="true"]');
		await gone("[data-error-line]");
	});

	it("lets an Admin who is no owner read the forwards with nothing to press", async () => {
		const { page, box, web } = await opened({ reader: "admin", forwards: true });
		await page.user.click(await present(row(web)));
		await present(`[data-ports-sheet="${web.forward}"]`);
		await page.loaded();
		assert.ok(none(`[data-ports-forward-port="${box}"]`), "no Forward a port");
		assert.ok(none(`[data-ports-close="${web.forward}"]`), "no Close");
	});
});

/** A refusal of the server's, its words Radius's. */
const refusal = (key: "noForward" | "forwardsFailed", details: string) =>
	new PluginError("pi.ports.refused", "refused", { message: radius.message(key), details });
