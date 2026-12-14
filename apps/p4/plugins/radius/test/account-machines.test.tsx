// The Radius thing's machines (`account-machines.tsx`, `enrollment-sheet.tsx`) on page stand-ins:
// - with 20 machines listed, one going offline renders that machine's row alone (the list keeps every other row);
// - an enrollment code works once, so each opening of "Add a machine" asks Radius for a fresh code; reopened while an
//   earlier ask is out, the sheet shows only the last ask's code, whichever answers first;
// - the owner's machines at Radius refused: "Add a machine" says why instead of staying greyed;
// - the switch and adding a machine are separate acts: a switch under way leaves Add to press, and each refusal shows
//   under its own control.
// The machines in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInList,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { RadiusAccountSettings } from "../account-settings.tsx";
import { type Listing, RadiusAccount, RadiusMachineRow } from "../contract.ts";
import { type Enrollment, RadiusMachines } from "../own.ts";

const pi = ids.workspace("pi");
const account = ids.thing("radius", RadiusAccount);

/** The Radius thing's Settings part, held as its host holds it. */
function Account({ readOnly }: { readonly readOnly: boolean }) {
	const hold = useThing(RadiusAccount, pi, account, []);
	return hold.kind === "ready" ? (
		<RadiusAccountSettings held={hold.held} readOnly={readOnly} route={NO_ROUTE} thing={account} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The machines' order on the Radius thing: by name, then id. */
const Rows = ordered(RadiusMachineRow, { key: ["server"], order: ["name", "server"] });

/** Machine `n` of the listing, online and in Pi. */
const machine = (n: number): RadiusMachineRow => ({
	server: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
	name: `machine ${String(n).padStart(2, "0")}`,
	status: "online",
	lastSeenAt: "2026-12-13T10:00:00Z",
	inPi: "made",
});

/** An enrollment of code `n`. */
const enrollmentOf = (n: number): Enrollment => ({
	code: `code-${n}`,
	expiresAt: "2026-12-13T10:10:00Z",
	install: { sh: `install code-${n}`, ps1: `install.ps1 code-${n}` },
});

/** What the page's Radius serves: the listing, and how each act answers (by default at once). */
type Served = {
	readonly machines?: StandInList<typeof RadiusMachineRow>;
	/** Answers ask `n` (from 1) of an enrollment code. */
	readonly enroll?: (n: number) => Promise<void>;
	readonly setSync?: () => Promise<null>;
	readonly addMachine?: () => Promise<null>;
	/** The owner's machines at Radius refused: their object fails. */
	readonly radiusDown?: boolean;
};

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The page with the Radius thing, Anna its owner with Manage, its part drawn (`readOnly`: shown from above). */
async function opened(served: Served, readOnly = false): Promise<PageStandIns> {
	const machines = served.machines ?? standInRows("machines", Rows, []);
	const listing = standInValue<Listing>({ kind: "listed" });
	let minted = 0;
	const on = await pageStandIns(
		{
			builtIns: ["things"],
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] }],
			},
			serve: [
				machines,
				standIn(RadiusAccount, ({ self, answer }) => ({
					account: () =>
						constant({
							status: "signedIn",
							user: "owner",
							organization: "org",
							gateway: "https://radius.example",
						}),
					sync: () => constant(true),
					listing: () => listing.watch(self),
					machines: () => machines.list(self, "machines").value,
					models: () => constant(true),
					tools: () => constant(false),
					remote: () => constant(false),
					remoteStatus: () => constant({ status: "off" }),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
					setSync: async () => (served.setSync ?? (async () => null))(),
					addMachine: async () => (served.addMachine ?? (async () => null))(),
					setModels: (args, ctx) => answer("setModels", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					setRemote: (args, ctx) => answer("setRemote", args, ctx),
				})),
				{
					serve: (host) =>
						host.serve(
							RadiusMachines,
							(_params, _principal, _admitted, self) => {
								if (served.radiusDown === true) throw new Error("test: Radius is down");
								return {
									listing: constant({ kind: "listed" }),
									machines: machines.list(self, "radius-machines").value,
									enroll: async () => {
										const n = ++minted;
										await (served.enroll ?? (async () => {}))(n);
										return enrollmentOf(n);
									},
									remove: async () => null,
								};
							},
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
	page = on;
	// jsdom has no Web Animations (Base UI's scroll area asks for them); set in the page's window.
	Element.prototype.getAnimations = () => [];
	on.render(<Account readOnly={readOnly} />);
	return on;
}

/** The macOS and Linux command the sheet shows. */
const sh = () => document.querySelector('[data-radius-install="sh"]')?.textContent ?? "";

/** Opens "Add a machine". */
async function openSheet(on: PageStandIns): Promise<void> {
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-enroll]")?.disabled, false),
	);
	await on.user.click(document.querySelector<HTMLElement>("[data-radius-enroll]")!);
	await waitFor(() => assert.ok(document.querySelector("[data-radius-enrollment]") !== null));
}

/** Closes the sheet. */
async function closeSheet(on: PageStandIns): Promise<void> {
	await on.user.click(document.querySelector<HTMLElement>("[data-sheet-close]")!);
	await waitFor(() => assert.ok(document.querySelector("[data-radius-enrollment]") === null));
}

/** The words of every refusal line shown, in order. */
const errorLines = () => [...document.querySelectorAll("[data-error-line]")].map((line) => line.textContent ?? "");

describe("the Radius thing's machines on the page", () => {
	it("renders only the machine that changed", async () => {
		const first = Array.from({ length: 20 }, (_, n) => machine(n));
		const machines = standInRows("machines", Rows, first);
		const on = await opened({ machines }, true);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-radius-machine]").length, 20));
		on.rendered("MachineRow");
		machines.set(first.map((row, n) => (n === 0 ? { ...row, status: "offline" } : { ...row })));
		await waitFor(() => assert.equal(document.querySelectorAll('[data-radius-status="offline"]').length, 1));
		assert.deepEqual(on.rendered("MachineRow"), [first[0]!.server]);
		assert.deepEqual(on.errors, []);
	});
});

describe("Add a machine", () => {
	it("asks a fresh code at each opening (a code works once)", async () => {
		const on = await opened({});
		await openSheet(on);
		await waitFor(() => assert.ok(sh().includes("install code-1"), sh()));
		await closeSheet(on);
		// The owner ran code-1 on machine A; now adds machine B.
		await openSheet(on);
		await waitFor(() => assert.ok(sh().includes("install code-2"), sh()));
		assert.deepEqual(on.errors, []);
	});

	it("shows only the last opening's code when an earlier ask answers last", async () => {
		const answers = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const on = await opened({ enroll: (n) => answers[n - 1]!.promise });
		await openSheet(on);
		await closeSheet(on);
		await openSheet(on);
		answers[1]!.resolve();
		await waitFor(() => assert.ok(sh().includes("install code-2"), sh()));
		answers[0]!.resolve();
		// The first ask's answer came (New code is pressable again once no ask is out): nothing shown changes.
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-new-code]")?.disabled, false),
		);
		assert.ok(sh().includes("install code-2"), sh());
		assert.deepEqual(on.errors, []);
	});

	it("says why when the owner's machines at Radius are refused", async () => {
		const on = await opened({ radiusDown: true });
		await waitFor(() =>
			assert.ok(
				errorLines().some((line) => line !== ""),
				"a refusal shows",
			),
		);
		assert.equal(
			document.querySelector<HTMLButtonElement>("[data-radius-enroll]")?.disabled,
			true,
			"nothing to ask while refused",
		);
		// The one error: the object's failure, as the host reports it.
		assert.ok(
			on.errors.length > 0 && on.errors.every((error) => JSON.stringify(error).includes("Radius is down")),
			JSON.stringify(on.errors),
		);
	});
});

describe("the switch and Add to Pi", () => {
	it("are separate acts: a switch under way leaves Add to press, and each refusal shows once", async () => {
		const listed = standInRows("machines", Rows, [{ ...machine(1), inPi: "none" }]);
		const switched = Promise.withResolvers<null>();
		const on = await opened({
			machines: listed,
			setSync: () => switched.promise,
			addMachine: async () => {
				throw new Error("Radius doesn't list that machine now.");
			},
		});
		await waitFor(() => assert.ok(document.querySelector("[data-radius-add]") !== null));
		await on.user.click(document.querySelector<HTMLElement>("[data-radius-sync]")!);
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLElement>("[data-radius-sync]")?.dataset.disabled, ""),
		);
		assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-add]")?.disabled, false, "Add stays");
		await on.user.click(document.querySelector<HTMLButtonElement>("[data-radius-add]")!);
		await waitFor(() =>
			assert.deepEqual(
				errorLines().filter((line) => line !== ""),
				["Radius doesn't list that machine now."],
			),
		);
		switched.resolve(null);
		assert.deepEqual(on.errors, []);
	});
});
