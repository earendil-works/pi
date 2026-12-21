// The Radius thing's machines (`account-machines.tsx`, `enrollment-sheet.tsx`) on page stand-ins:
// - with 20 machines listed, one going offline renders that machine's row alone (the list keeps every other row);
// - an enrollment code works once, so each opening of "Add a machine" asks Radius for a fresh code; reopened while an
//   earlier ask is out, the sheet shows only the last ask's code, whichever answers first, and no earlier ask's refusal;
// - a code Radius refuses: the sheet says why, and New code asks again;
// - the switch and adding a machine are separate acts: a switch under way leaves Add to press, and each refusal shows
//   under its own control. Once sync takes Add away its refusal goes too; focus follows only a focused Add.
// The machines in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInList,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RadiusAccountSettings } from "../account-settings.tsx";
import { type Enrollment, type Listing, RadiusAccount, RadiusMachineRow } from "../contract.ts";

const pi = ids.workspace("pi");
const account = ids.thing("radius", RadiusAccount);

/** The Radius thing's Settings part, held as its host holds it. */
function Account({ readOnly }: { readonly readOnly: boolean }) {
	const hold = useThing(RadiusAccount, pi, account, []);
	return hold.kind === "ready" ? (
		<RadiusAccountSettings
			held={hold.held}
			readOnly={readOnly}
			kept={null}
			route={NO_ROUTE}
			thing={account}
			workspace={pi}
		/>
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
					remoteName: () => constant({ chosen: null, device: "studio" }),
					device: () => constant({ kind: "off" }),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
					setSync: async () => (served.setSync ?? (async () => null))(),
					addMachine: async () => (served.addMachine ?? (async () => null))(),
					enroll: async () => {
						const n = ++minted;
						await (served.enroll ?? (async () => {}))(n);
						return enrollmentOf(n);
					},
					setModels: (args, ctx) => answer("setModels", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					setRemote: (args, ctx) => answer("setRemote", args, ctx),
					setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
					setDevice: (args, ctx) => answer("setDevice", args, ctx),
					replaceDevice: (args, ctx) => answer("replaceDevice", args, ctx),
					manageDevice: (args, ctx) => answer("manageDevice", args, ctx),
				})),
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

	// Astra, ERNDL-1793 round 1: a closed opening's late refusal showed under the newer opening's code.
	it("shows no earlier opening's refusal over the last opening's code", async () => {
		const answers = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const on = await opened({ enroll: (n) => answers[n - 1]!.promise });
		await openSheet(on);
		await closeSheet(on);
		await openSheet(on);
		answers[1]!.resolve();
		await waitFor(() => assert.ok(sh().includes("install code-2"), sh()));
		answers[0]!.reject(new Error("first opening failed"));
		// The first ask's answer came (New code is pressable again once no ask is out).
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-new-code]")?.disabled, false),
		);
		assert.ok(sh().includes("install code-2"), sh());
		assert.ok(!document.body.textContent?.includes("first opening failed"), "no earlier opening's refusal");
	});

	it("says why when Radius refuses a code, and New code asks again", async () => {
		const on = await opened({
			enroll: async (n) => {
				if (n === 1) throw new Error("Radius refused the enrollment.");
			},
		});
		await openSheet(on);
		await waitFor(() => assert.ok(errorLines().includes("Radius refused the enrollment."), String(errorLines())));
		assert.equal(sh(), "", "no code shown");
		await on.user.click(document.querySelector<HTMLElement>("[data-radius-new-code]")!);
		await waitFor(() => assert.ok(sh().includes("install code-2"), sh()));
		assert.ok(!errorLines().includes("Radius refused the enrollment."), "the refusal went with the new ask");
	});
});

describe("the switch and Add to Pi", () => {
	it("drops a refusal when sync adds the machine, even if it later becomes addable again", async () => {
		const machines = standInRows("machines", Rows, [{ ...machine(1), inPi: "none" }]);
		const on = await opened({
			machines,
			addMachine: async () => {
				throw new Error("Machine unavailable.");
			},
		});
		await on.user.click(await on.screen.findByRole("button", { name: "Add to Pi" }));
		await on.screen.findByText("Machine unavailable.");
		machines.set([machine(1)]);
		await waitFor(() => assert.ok(document.querySelector('[data-radius-in-pi="made"]') !== null));
		assert.deepEqual(errorLines(), []);
		machines.set([{ ...machine(1), inPi: "deleted" }]);
		await on.screen.findByRole("button", { name: "Add it back" });
		assert.deepEqual(errorLines(), []);
		assert.deepEqual(on.errors, []);
	});

	it("hands focus from a disappearing Add to the next Add, then to Add a machine", async () => {
		const last = { ...machine(3), inPi: "deleted" } as const;
		const machines = standInRows("machines", Rows, [{ ...machine(1), inPi: "none" }, machine(2), last]);
		let calls = 0;
		const on = await opened({
			machines,
			addMachine: async () => {
				calls++;
				return null;
			},
		});
		const first = await on.screen.findByRole("button", { name: "Add to Pi" });
		const second = on.screen.getByRole("button", { name: "Add it back" });
		first.focus();
		await on.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(calls, 1));
		assert.ok(document.activeElement === first, "still focused until sync removes Add");
		machines.set([machine(1), machine(2), last]);
		await waitFor(() => assert.ok(document.activeElement === second, "next Add focused"));
		await on.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(calls, 2));
		machines.set([machine(1), machine(2), machine(3)]);
		await waitFor(() => assert.ok(document.activeElement?.matches("[data-radius-enroll]")));
		assert.deepEqual(on.errors, []);
	});

	it("leaves focus where the owner moved it before sync removed Add", async () => {
		const machines = standInRows("machines", Rows, [{ ...machine(1), inPi: "none" }]);
		const on = await opened({ machines });
		await on.user.click(await on.screen.findByRole("button", { name: "Add to Pi" }));
		const name = on.screen.getByRole("textbox", { name: "Name" });
		await on.user.click(name);
		machines.set([machine(1)]);
		await waitFor(() => assert.ok(document.querySelector("[data-radius-add]") === null));
		assert.ok(document.activeElement === name);
		assert.deepEqual(on.errors, []);
	});

	it("keeps other machine rows available while adding one and shows errors under the affected machine", async () => {
		const machines = standInRows(
			"machines",
			Rows,
			[1, 2].map((n) => ({ ...machine(n), inPi: "none" as const })),
		);
		const adding = Promise.withResolvers<null>();
		let calls = 0;
		const on = await opened({
			machines,
			addMachine: async () => {
				if (++calls === 1) return adding.promise;
				throw new Error("Second machine unavailable.");
			},
		});
		await waitFor(() => assert.equal(document.querySelectorAll("[data-radius-add]").length, 2));
		const [first, second] = document.querySelectorAll<HTMLButtonElement>("[data-radius-add]");
		await on.user.click(first!);
		await waitFor(() => assert.equal(first!.getAttribute("aria-busy"), "true"));
		await on.user.click(second!);
		await on.screen.findByText("Second machine unavailable.");
		adding.reject(new Error("First machine unavailable."));
		await waitFor(() =>
			assert.deepEqual(errorLines(), ["First machine unavailable.", "Second machine unavailable."]),
		);
		assert.deepEqual(on.errors, []);
	});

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
