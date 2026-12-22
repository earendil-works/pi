// The port forwards' Settings part (`forwards-settings.tsx`, `forward-sheet.tsx`, `open-sheet.tsx`) on page stand-ins:
// a machine's forwards live by port under its name, and a machine whose forwards can't be read keeps its section and
// says why (it dropped out without a word). At a desktop's width, each machine's `ForwardsOn` the case's: the owner
// forwards a port (the open sheet's call), opens its row's sheet (its address with Open and Copy link), makes it public
// (its public address shows) and closes it, each through its call; a machine whose kind carries no forwards isn't
// shown; one that can't forward now says why and offers no Forward a port, the open sheet closed by Back; an Admin who
// is no owner reads the forwards with nothing to press; with remote access off, the owner gets Radius's offer of it
// (turning it on in place) instead of the link to Global → Radius. In a browser on the real server (`web.test.ts`): the owner's
// forward at a phone's width through the test carrier, and a session's Settings listing what its agents opened
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	ordered,
	Pi,
	PluginError,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, MachineRow, Machines } from "@earendil-works/pi-roam/v1/environments";
import { RadiusAccount, RadiusMachineRow, messages as radius } from "@earendil-works/pi-roam/v1/radius";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInAnswers,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Forward, type ForwardStatus, ForwardsOn, PortsKind, type PortsSwitch } from "../contract.ts";
import { ForwardsSettings } from "../forwards-settings.tsx";

const pi = ids.workspace("pi");
const account = ids.thing("account", RadiusAccount);
const ports = ids.thing("ports", PortsKind);
// A machine's id as the page reads it: any thing implementing the machine interface.
const box = ids.thing("box", Machine) as MachineId;

/** The tools' switches off: none. */
const ALL_ON: PortsSwitch[] = [];

/** The machine the reader sees at Pi. */
const BOX: Static<typeof MachineRow> = {
	machine: box,
	name: "Build box",
	sortName: "build box",
	access: "use",
	agentsWork: true,
	status: "ready",
};

/** `Machines` at Pi: the build box. */
const MACHINES: StandIn = (() => {
	const rows = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), [
		BOX,
	]);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: rows.list(self, "machines").value }),
				{
					admit: () => constant(allow({})),
				},
			);
		},
	};
})();

/** A forward the box carries. */
const WEB: Forward = {
	forward: "web" as Forward["forward"],
	port: 5173,
	name: "web",
	public: false,
	opened: null,
	url: "https://web.example",
	publicUrl: null,
};

/** `ForwardsOn` of the box: its forwards (`forwards`), or a follow that fails (`undefined`). */
function forwardsOn(forwards: readonly Forward[] | undefined): StandIn {
	const rows = standInRows("forwards", ordered(Forward, { key: ["forward"], order: ["port"] }), forwards ?? []);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(
				ForwardsOn,
				(_params, _principal, _admitted, self) => {
					if (forwards === undefined) throw new Error("the carrier can't be reached");
					return { status: constant({ kind: "ready" } as const), forwards: rows.list(self, "forwards").value };
				},
				{ admit: () => constant(allow({ kind: ids.kind("test.box") })) },
			);
		},
	};
}

/** The part at Pi, held as its host holds it. */
function Settings() {
	const hold = useThing(PortsKind, pi, ports, NO_READ);
	return hold.kind === "ready" ? (
		<ForwardsSettings held={hold.held} readOnly={false} kept={null} route={NO_ROUTE} thing={ports} workspace={pi} />
	) : null;
}

const NO_READ = [] as const;

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

describe("port forwards' Settings", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The part for an owner with Read on port forwards, `ForwardsOn` served by `served`. */
	async function opened(served: StandIn, allowWarnings?: string): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: ids.person("olga"), name: "Olga", owner: true },
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: ports, kind: PortsKind.name, name: "Port forwards", ticks: ["read", "manage"] }],
				},
				serve: [
					MACHINES,
					served,
					standIn(PortsKind, ({ answer }) => ({
						open: (args, ctx) => answer("open", args, ctx),
						setPublic: (args, ctx) => answer("setPublic", args, ctx),
						close: (args, ctx) => answer("close", args, ctx),
						forwardsOn: (args, ctx) => answer("forwardsOn", args, ctx),
						forwardPort: (args, ctx) => answer("forwardPort", args, ctx),
						closePort: (args, ctx) => answer("closePort", args, ctx),
						disabled: () => constant(ALL_ON),
						switchTool: (args, ctx) => answer("switchTool", args, ctx),
					})),
				],
				...(allowWarnings === undefined ? {} : { allowWarnings }),
			},
			context,
		);
		page.render(<Settings />);
		return page;
	}

	it("lists a machine's forwards under its name", async () => {
		const on = await opened(forwardsOn([WEB]));
		await waitFor(() => assert.ok(document.querySelector(`[data-ports-forward="${WEB.forward}"]`) !== null));
		assert.ok(
			document.querySelector(`[data-ports-machine="${box}"]`)?.textContent?.includes("Build box"),
			"under the machine's name",
		);
		assert.deepEqual(on.errors, []);
	});

	// Page audit round 2 (auth-small-1 P7): a failed `ForwardsOn` dropped the machine's section, heading and all.
	it("keeps a machine's section and says why when its forwards can't be read", async () => {
		await opened(forwardsOn(undefined), "the stand-in's ForwardsOn fails on purpose");
		await waitFor(() =>
			assert.ok(document.querySelector(`[data-ports-machine="${box}"] [data-error-line]`) !== null),
		);
		assert.ok(
			document.querySelector(`[data-ports-machine="${box}"]`)?.textContent?.includes("Build box"),
			"under the machine's name",
		);
	});
});

/** An old host: a machine whose kind carries no forwards. */
const bare = ids.thing("bare", Machine) as MachineId;

/** Its row at Pi. */
const BARE: Static<typeof MachineRow> = { ...BOX, machine: bare, name: "Old host", sortName: "old host" };

/** The forward the owner opens on the box: port 5173, named Web, private. */
const F1: Forward = { ...WEB, forward: "f1" as Forward["forward"], name: "Web", url: "https://fwd--box--f1.example" };

/**
 * Each machine's forwards as the case sets them: the box's `forwards` and `status` (ready to begin with), the old host's
 * none (its kind carries no forwards).
 */
function carrier() {
	const forwards = standInRows("box-forwards", ordered(Forward, { key: ["forward"], order: ["port"] }), []);
	const none = standInRows("bare-forwards", ordered(Forward, { key: ["forward"], order: ["port"] }), []);
	const status = standInValue<ForwardStatus>({ kind: "ready" });
	const machines = standInRows(
		"both-machines",
		ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }),
		[BOX, BARE],
	);
	const served: StandIn = {
		serve: (host) => {
			forwards.serve(host);
			none.serve(host);
			machines.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: machines.list(self, "machines").value }),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				ForwardsOn,
				({ machine }, _principal, _admitted, self) =>
					machine === box
						? { status: status.watch(self), forwards: forwards.list(self, "forwards").value }
						: { status: constant({ kind: "none" } as const), forwards: none.list(self, "forwards").value },
				{ admit: () => constant(allow({ kind: ids.kind("test.box") })) },
			);
		},
	};
	return { forwards, status, machines, served };
}

/** The Radius thing signed in with remote access off, for Radius's offer of it (Manage). */
function signedInRadius(): readonly StandIn[] {
	const machines = standInRows(
		"radius-machines",
		ordered(RadiusMachineRow, { key: ["server"], order: ["name", "server"] }),
		[],
	);
	return [
		machines,
		standIn(RadiusAccount, ({ self, answer }) => ({
			account: () =>
				constant({
					status: "signedIn" as const,
					user: "olga@example.com",
					organization: "Example",
					gateway: "https://radius.example",
				}),
			sync: () => constant(true),
			listing: () => constant({ kind: "listed" as const }),
			machines: () => machines.list(self, "machines").value,
			models: () => constant(true),
			tools: () => constant(false),
			remote: () => constant(false),
			remoteStatus: () => constant({ status: "off" as const }),
			remoteName: () => constant({ chosen: null, device: "studio" }),
			device: () => constant({ kind: "off" as const }),
			signIn: (args, ctx) => answer("signIn", args, ctx),
			signOut: (args, ctx) => answer("signOut", args, ctx),
			setSync: (args, ctx) => answer("setSync", args, ctx),
			addMachine: (args, ctx) => answer("addMachine", args, ctx),
			enroll: (args, ctx) => answer("enroll", args, ctx),
			setModels: (args, ctx) => answer("setModels", args, ctx),
			setTools: (args, ctx) => answer("setTools", args, ctx),
			setRemote: (args, ctx) => answer("setRemote", args, ctx),
			setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
			setDevice: (args, ctx) => answer("setDevice", args, ctx),
			replaceDevice: (args, ctx) => answer("replaceDevice", args, ctx),
		})),
	];
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Waits until nothing matches `selector`. */
function absent(selector: string): Promise<void> {
	return waitFor(() => assert.ok(document.querySelector(selector) === null, `${selector} gone`));
}

describe("port forwards' Settings on stand-ins (desktop)", () => {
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

	/** The part at Pi for `owner` (else an Admin who is no owner), the machines' forwards served by `served`. */
	async function opened(
		served: StandIn | readonly StandIn[],
		owner: boolean,
		answers?: StandInAnswers,
		kind: typeof Pi.name | typeof SessionWorkspace.name = Pi.name,
	): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: ids.person("olga"), name: "Olga", owner },
				builtIns: ["things", "environments", "transcript", "preferences", "ports", "radius"],
				tree: {
					workspace: pi,
					kind,
					name: "Pi",
					things: [
						{ thing: ports, kind: PortsKind.name, name: "Port forwards", ticks: ["read", "manage"] },
						{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] },
					],
				},
				serve: [
					...[served].flat(),
					standIn(PortsKind, ({ answer }) => ({
						open: (args, ctx) => answer("open", args, ctx),
						setPublic: (args, ctx) => answer("setPublic", args, ctx),
						close: (args, ctx) => answer("close", args, ctx),
						forwardsOn: (args, ctx) => answer("forwardsOn", args, ctx),
						forwardPort: (args, ctx) => answer("forwardPort", args, ctx),
						closePort: (args, ctx) => answer("closePort", args, ctx),
						disabled: () => constant(ALL_ON),
						switchTool: (args, ctx) => answer("switchTool", args, ctx),
					})),
				],
				...(answers === undefined ? {} : { answers }),
				viewport: DESKTOP,
			},
			context,
		);
		page.render(<Settings />);
		return page;
	}

	/** The calls made since `from`, each its method and arguments. */
	const called = (from: number) => page!.log.calls.slice(from).map(({ method, args }) => ({ method, args }));

	it("the owner forwards a port, makes it public and closes it", async () => {
		const { forwards, served } = carrier();
		await opened(served, true, ({ method }) => (["open", "setPublic", "close"].includes(method) ? null : undefined));
		await page!.user.click(await present(`[data-ports-forward-port="${box}"]`));
		assert.ok(document.querySelector(`[data-ports-machine="${bare}"]`) === null, "a kind carrying none isn't shown");
		await page!.user.type(await present("[data-ports-port]"), "5173");
		await page!.user.type(await present("[data-ports-name]"), "Web");
		await page!.user.click(await present("[data-ports-submit]"));
		await absent("[data-ports-open-sheet]");
		assert.deepEqual(called(0), [{ method: "open", args: { machine: box, port: 5173, public: false, name: "Web" } }]);
		forwards.set([F1]);
		await page!.user.click(await present('[data-ports-forward="f1"]'));
		await present('[data-ports-sheet="f1"]');
		assert.equal(
			document.querySelector('[data-ports-open="owner"]')?.getAttribute("href"),
			"https://fwd--box--f1.example",
			"its address to open",
		);
		await present('[data-ports-copy="owner"]');
		await page!.user.click(await present('[data-ports-public-switch="f1"]'));
		await waitFor(() =>
			assert.deepEqual(called(1), [{ method: "setPublic", args: { machine: box, forward: "f1", public: true } }]),
		);
		forwards.set([{ ...F1, public: true, publicUrl: "https://public--f1.example" }]);
		await present('[data-ports-open="public"]');
		await page!.user.click(await present('[data-ports-close="f1"]'));
		await waitFor(() => assert.deepEqual(called(2), [{ method: "close", args: { machine: box, forward: "f1" } }]));
		forwards.set([]);
		await absent('[data-ports-forward="f1"]');
	});

	it("says why a machine can't forward now, and closes the open sheet with Back", async () => {
		const { status, served } = carrier();
		await opened(served, true);
		await page!.user.click(await present(`[data-ports-forward-port="${box}"]`));
		await present("[data-ports-open-sheet]");
		page!.back();
		await absent("[data-ports-open-sheet]");
		status.set({
			kind: "unavailable",
			problem: { message: { namespace: "pi.ports", key: "noCarrier", params: [] }, details: "offline" },
		});
		await present('[data-ports-unavailable="noCarrier"]');
		assert.ok(
			document.querySelector(`[data-ports-forward-port="${box}"]`) === null,
			"nothing to forward while unavailable",
		);
	});

	it("links only setup problems to Global while the account is visible, without hiding existing forwards", async () => {
		const { status, forwards, served } = carrier();
		forwards.set([F1]);
		const on = await opened(served, false);
		for (const key of ["forwardsSignedOut", "forwardsRemoteOff"] as const) {
			status.set({ kind: "unavailable", problem: { message: radius.message(key), details: "setup" } });
			await present(`[data-ports-unavailable="${key}"]`);
			const link = await present("[data-ports-unavailable] a[data-ports-setup]");
			assert.equal(link.getAttribute("href"), `/at/w/${pi}/t/${account}/settings`);
			assert.ok(link.closest("li") === null, "setup is inline with the explanation, not a forward row");
			await absent("[data-ports-details-toggle]");
		}
		on.behavior.setTicks(account, []);
		await absent("[data-ports-setup]");
		await present('[data-ports-forward="f1"]');
		on.behavior.setTicks(account, ["manage"]);
		await present("[data-ports-setup]");
		status.set({ kind: "unavailable", problem: { message: radius.message("forwardsFailed"), details: "offline" } });
		await absent("[data-ports-setup]");
		await absent("[data-ports-details]");
		const details = await present("[data-ports-details-toggle]");
		assert.equal(details.textContent, "Details");
		await on.user.click(details);
		assert.equal((await present("[data-ports-details]")).textContent, "offline");
		const copy = await on.screen.findByRole("button", { name: "Copy details" });
		// Stand-ins load no CSS. Elanor reads the checkmark duration when copying.
		copy.style.setProperty("--semantic-duration-confirmation", "0ms");
		await on.user.click(copy);
		assert.equal(await navigator.clipboard.readText(), "offline");
		status.set({ kind: "unavailable", problem: { message: radius.message("forwardsFailed"), details: "" } });
		await absent("[data-ports-details-toggle]");
		await present('[data-ports-unavailable="forwardsFailed"]');
		status.set({ kind: "ready" });
		await absent("[data-ports-unavailable]");
	});

	it("gives the owner Radius's offer for remote access off instead of the link, turning it on in place", async () => {
		const { status, served } = carrier();
		const on = await opened([served, ...signedInRadius()], true, ({ method }) =>
			method === "setRemote" ? null : undefined,
		);
		status.set({ kind: "unavailable", problem: { message: radius.message("forwardsRemoteOff"), details: "setup" } });
		await present('[data-ports-unavailable="forwardsRemoteOff"]');
		const turnOn = await present("[data-radius-remote-on]");
		assert.ok(document.querySelector("[data-ports-setup]") === null, "no link beside the offer");
		const from = on.log.calls.length;
		await on.user.click(turnOn);
		await waitFor(() => assert.equal(called(from).length, 1));
		assert.deepEqual(called(from), [{ method: "setRemote", args: { on: true } }]);
		assert.deepEqual(on.errors, []);
	});

	it("drops the session sheet on narrowing and keeps a pending write and refusal through folding Details", async () => {
		const { forwards, served } = carrier();
		forwards.set([
			{ ...F1, opened: { kind: "agent", session: ids.session(pi), conversation: ids.conversation("1") } },
		]);
		const reply = Promise.withResolvers<void>();
		const on = await opened(
			served,
			true,
			async ({ method }) => {
				if (method !== "setPublic") return undefined;
				await reply.promise;
				throw new PluginError("pi.ports.refused", "refused", { message: radius.message("noForward"), details: "" });
			},
			SessionWorkspace.name,
		);
		const row = '[data-ports-forward="f1"]';
		await on.user.click(await present(row));
		await present("[data-ports-sheet]");
		on.behavior.setViewport(PHONE);
		const details = await present(`${row}[aria-expanded]`);
		await absent("[data-ports-sheet], [data-ports-inline]");
		await on.user.click(details);
		try {
			await on.user.click(await present("[data-ports-public-switch]"));
			await present("[data-ports-public-switch][data-disabled]");
			await on.user.click(details);
			await absent("[data-ports-inline]");
			await on.user.click(details);
			await present("[data-ports-public-switch][data-disabled]");
			await present("[data-ports-close][disabled]");
			assert.equal(called(0).length, 1);
		} finally {
			reply.resolve();
		}
		await present("[data-ports-inline] [data-error-line]");
		await on.user.click(details);
		await absent("[data-ports-inline]");
		await on.user.click(details);
		await present("[data-ports-inline] [data-error-line]");
		on.behavior.setViewport(DESKTOP);
		await present(`${row}:not([aria-expanded])`);
		await absent("[data-ports-sheet], [data-ports-inline]");
	});

	it("ends a draft if the machine stops forwarding, and explains when no machine supports it", async () => {
		const { status, served } = carrier();
		const on = await opened(served, true);
		await on.user.click(await present("[data-ports-forward-port]"));
		await present("[data-ports-open-sheet]");
		status.set({ kind: "none" });
		await present("[data-ports-unsupported]");
		await absent("[data-ports-open-sheet]");
		status.set({ kind: "ready" });
		await present("[data-ports-forward-port]");
		await absent("[data-ports-unsupported], [data-ports-open-sheet]");
	});

	it("retains all three creation fields on refusal and retries only on submit", async () => {
		const { served } = carrier();
		let attempts = 0;
		const on = await opened(served, true, ({ method }) => {
			if (method !== "open") return undefined;
			if (++attempts === 1)
				throw new PluginError("pi.ports.refused", "refused", {
					message: radius.message("forwardsFailed"),
					details: "offline",
				});
			return F1;
		});
		await on.user.click(await present("[data-ports-forward-port]"));
		await on.user.type(await present("[data-ports-port]"), "5173");
		await on.user.type(await present("[data-ports-name]"), "Web");
		await on.user.click(await present("[data-ports-open-public]"));
		assert.deepEqual(called(0), []);
		await on.user.click(await present("[data-ports-submit]"));
		await present("[data-ports-open-sheet] [data-error-line]");
		await on.user.click(await present("[data-ports-submit]"));
		await absent("[data-ports-open-sheet]");
		const request = { method: "open", args: { machine: box, port: 5173, name: "Web", public: true } };
		assert.deepEqual(called(0), [request, request]);
	});

	it("removes management live when the owner loses Use on the machine", async () => {
		const { machines, forwards, served } = carrier();
		forwards.set([F1]);
		const on = await opened(served, true);
		await on.user.click(await present('[data-ports-forward="f1"]'));
		await present("[data-ports-close]");
		machines.set([{ ...BOX, access: "read" }]);
		await absent("[data-ports-close], [data-ports-forward-port]");
		await present("[data-ports-public-switch][data-disabled]");
		await present("[data-ports-copy]");
	});

	it("keeps the saved access during a public switch refusal and lets the owner retry", async () => {
		const { forwards, served } = carrier();
		forwards.set([F1]);
		const reply = Promise.withResolvers<void>();
		let attempts = 0;
		const on = await opened(served, true, async ({ method }) => {
			if (method !== "setPublic") return undefined;
			if (++attempts === 1) {
				await reply.promise;
				throw new PluginError("pi.ports.refused", "refused", { message: radius.message("noForward"), details: "" });
			}
			const changed = { ...F1, public: true };
			forwards.set([changed]);
			return changed;
		});
		await on.user.click(await present('[data-ports-forward="f1"]'));
		const toggle = await present("[data-ports-public-switch]");
		await on.user.click(toggle);
		await present("[data-ports-public-switch][data-disabled]");
		assert.equal(toggle.getAttribute("aria-checked"), "false");
		reply.resolve();
		await present("[data-ports-sheet] [data-error-line]");
		assert.equal(toggle.getAttribute("aria-checked"), "false");
		await on.user.click(toggle);
		await present('[data-ports-public-switch][aria-checked="true"]');
		await absent("[data-error-line]");
	});

	it("lets an Admin who is no owner read the forwards with nothing to press", async () => {
		const { forwards, served } = carrier();
		forwards.set([F1]);
		await opened(served, false);
		await page!.user.click(await present('[data-ports-forward="f1"]'));
		await present('[data-ports-sheet="f1"]');
		assert.ok(document.querySelector(`[data-ports-forward-port="${box}"]`) === null, "no Forward a port");
		assert.ok(document.querySelector('[data-ports-close="f1"]') === null, "no Close");
	});
});
