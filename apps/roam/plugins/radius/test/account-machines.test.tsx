// The Radius thing's machines (`account-machines.tsx`, `enrollment-sheet.tsx`) in a page of its own on
// the real server, signed in to a stand-in Radius:
// - with 20 machines listed, one going offline renders that machine's row alone (the list keeps every other row);
// - an enrollment code works once, so each opening of "Add a machine" asks Radius for a fresh code; reopened while an
//   earlier ask is out, the sheet shows only the last ask's code, whichever answers first, and no earlier ask's refusal;
// - a code Radius refuses: the sheet says why, and New code asks again;
// - the switch and adding a machine are separate acts: a switch under way leaves Add to press, and each refusal shows
//   under its own control. Once sync takes Add away its refusal goes too; focus follows only a focused Add.
// The machines in a browser: `web.test.ts`.
// roam-test: server plugins/radius/test/radius-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { gone, present } from "../../../test/world-page.tsx";
import { RadiusAccount } from "../contract.ts";
import { type AccountAt, AccountPart, accountPage, ownerElsewhere } from "./account-world.tsx";
import { type AtRadius, deletedByHand, radiusLists, signedIn } from "./radius-case.node.ts";

/** Machine `n` as Radius lists it, online. */
const machine = (n: number): AtRadius => ({
	serverId: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
	name: `machine ${String(n).padStart(2, "0")}`,
	status: "online",
});

/**
 * The owner's page with the Radius thing's part drawn, the Pi signed in, Radius listing `machines`: those in `added` are
 * in Pi, those in `deleted` were deleted there by hand, the others wait for Add (the sync is off).
 */
async function opened(
	machines: readonly AtRadius[] = [],
	{ added = [], deleted = [] }: { readonly added?: readonly AtRadius[]; readonly deleted?: readonly AtRadius[] } = {},
): Promise<{ readonly page: ComponentPage; readonly at: AccountAt }> {
	const { page, at } = await accountPage({
		owner: true,
		signIn: signedIn,
		before: async (at) => {
			await ownerElsewhere(at, "setSync", { on: false });
			await radiusLists(machines);
			for (const { serverId } of [...added, ...deleted])
				await ownerElsewhere(at, "addMachine", { server: serverId });
			for (const { serverId } of deleted) await deletedByHand(serverId);
		},
	});
	page.render(<AccountPart {...at} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-radius-machine]").length, machines.length));
	await present("[data-radius-enroll]");
	await page.loaded();
	return { page, at };
}

/** The macOS and Linux command the sheet shows. */
const sh = () => document.querySelector('[data-radius-install="sh"]')?.textContent ?? "";

/** Waits until the sheet shows the command of the `n`th code Radius gave. */
const showsCode = (n: number) => waitFor(() => assert.ok(sh().endsWith(`-- code-${n}`), `shows code-${n}: "${sh()}"`));

/** Opens "Add a machine". */
async function openSheet(page: ComponentPage): Promise<void> {
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-enroll]")?.disabled, false),
	);
	await page.user.click(await present("[data-radius-enroll]"));
	await present("[data-radius-enrollment]");
}

/** Closes the sheet. */
async function closeSheet(page: ComponentPage): Promise<void> {
	await page.user.click(await present("[data-sheet-close]"));
	await gone("[data-radius-enrollment]");
}

/** Waits until New code can be pressed: no ask is out. */
const noAskOut = () =>
	waitFor(() => assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-new-code]")?.disabled, false));

/** The words of every refusal line shown, in order. */
const errorLines = () => [...document.querySelectorAll("[data-error-line]")].map((line) => line.textContent ?? "");

describe("the Radius thing's machines on the page", () => {
	it("renders only the machine that changed", async () => {
		const first = Array.from({ length: 20 }, (_, n) => machine(n));
		const { page } = await opened(first);
		page.rendered("MachineRow");
		await radiusLists(first.map((row, n) => (n === 0 ? { ...row, status: "offline" } : row)));
		await present('[data-radius-status="offline"]');
		await page.loaded();
		assert.deepEqual(page.rendered("MachineRow"), [first[0]!.serverId]);
	});
});

describe("Add a machine", () => {
	it("asks a fresh code at each opening (a code works once)", async () => {
		const { page } = await opened();
		await openSheet(page);
		await showsCode(1);
		await closeSheet(page);
		// The owner ran code-1 on machine A; now adds machine B.
		await openSheet(page);
		await showsCode(2);
	});

	it("shows only the last opening's code when an earlier ask answers last", async () => {
		const { page } = await opened();
		const first = page.calls.hold(RadiusAccount.contract, "enroll");
		await openSheet(page);
		await first.made;
		await closeSheet(page);
		await openSheet(page);
		// The second ask reaches Radius first: its code is the first given.
		await showsCode(1);
		first.release();
		await noAskOut();
		await page.loaded();
		await showsCode(1);
	});

	// Astra, ERNDL-1793 round 1: a closed opening's late refusal showed under the newer opening's code.
	it("shows no earlier opening's refusal over the last opening's code", async () => {
		const { page } = await opened();
		const first = page.calls.hold(RadiusAccount.contract, "enroll");
		await openSheet(page);
		await first.made;
		await closeSheet(page);
		await openSheet(page);
		await showsCode(1);
		first.refuse(new Error("first opening failed"));
		await noAskOut();
		await page.loaded();
		assert.ok(!document.body.textContent?.includes("first opening failed"), "a closed opening's refusal shows");
		await showsCode(1);
	});

	it("says why when Radius refuses a code, and New code asks again", async () => {
		const { page } = await opened();
		page.calls.refuse(RadiusAccount.contract, "enroll", new Error("Radius refused the enrollment."));
		await openSheet(page);
		await waitFor(() => assert.ok(errorLines().includes("Radius refused the enrollment."), String(errorLines())));
		assert.equal(sh(), "", "no code shown");
		await page.user.click(await present("[data-radius-new-code]"));
		await showsCode(1);
		assert.ok(!errorLines().includes("Radius refused the enrollment."), "the refusal went with the new ask");
	});
});

/** How many machines the page asked to add. */
const adds = (page: ComponentPage) => page.calls.log.filter(({ method }) => method === "addMachine").length;

describe("the switch and Add to Pi", () => {
	it("drops a refusal when sync adds the machine, even if it later becomes addable again", async () => {
		const { page, at } = await opened([machine(1)]);
		page.calls.refuse(RadiusAccount.contract, "addMachine", new Error("Machine unavailable."));
		await page.user.click(await page.screen.findByRole("button", { name: "Add to Pi" }));
		await page.screen.findByText("Machine unavailable.");
		await ownerElsewhere(at, "addMachine", { server: machine(1).serverId });
		await present('[data-radius-in-pi="made"]');
		assert.deepEqual(errorLines(), []);
		await deletedByHand(machine(1).serverId);
		await page.screen.findByRole("button", { name: "Add it back" });
		assert.deepEqual(errorLines(), []);
	});

	it("hands focus from a disappearing Add to the next Add, then to Add a machine", async () => {
		const [one, two, three] = [machine(1), machine(2), machine(3)];
		const { page } = await opened([one, two, three], { added: [two], deleted: [three] });
		const first = await page.screen.findByRole("button", { name: "Add to Pi" });
		const second = page.screen.getByRole("button", { name: "Add it back" });
		first.focus();
		const adding = page.calls.hold(RadiusAccount.contract, "addMachine");
		await page.user.keyboard("{Enter}");
		await adding.made;
		assert.ok(document.activeElement === first, "still focused until Add goes");
		adding.release();
		await waitFor(() => assert.ok(document.activeElement === second, "next Add focused"));
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(adds(page), 2));
		await waitFor(() => assert.ok(document.activeElement?.matches("[data-radius-enroll]")));
	});

	it("leaves focus where the owner moved it before sync removed Add", async () => {
		const { page } = await opened([machine(1)]);
		const adding = page.calls.hold(RadiusAccount.contract, "addMachine");
		await page.user.click(await page.screen.findByRole("button", { name: "Add to Pi" }));
		await adding.made;
		const name = page.screen.getByRole("textbox", { name: "Name" });
		await page.user.click(name);
		adding.release();
		await gone("[data-radius-add]");
		await page.loaded();
		assert.ok(document.activeElement === name);
	});

	it("keeps other machine rows available while adding one and shows errors under the affected machine", async () => {
		const { page } = await opened([machine(1), machine(2)]);
		const [first, second] = document.querySelectorAll<HTMLButtonElement>("[data-radius-add]");
		const adding = page.calls.hold(RadiusAccount.contract, "addMachine");
		await page.user.click(first!);
		await adding.made;
		await waitFor(() => assert.equal(first!.getAttribute("aria-busy"), "true"));
		page.calls.refuse(RadiusAccount.contract, "addMachine", new Error("Second machine unavailable."));
		await page.user.click(second!);
		await page.screen.findByText("Second machine unavailable.");
		adding.refuse(new Error("First machine unavailable."));
		await waitFor(() =>
			assert.deepEqual(errorLines(), ["First machine unavailable.", "Second machine unavailable."]),
		);
	});

	it("are separate acts: a switch under way leaves Add to press, and each refusal shows once", async () => {
		const { page } = await opened([machine(1)]);
		const switched = page.calls.hold(RadiusAccount.contract, "setSync");
		await page.user.click(await present("[data-radius-sync]"));
		await switched.made;
		await present("[data-radius-sync][data-disabled]");
		assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-add]")?.disabled, false, "Add stays");
		page.calls.refuse(RadiusAccount.contract, "addMachine", new Error("Radius doesn't list that machine now."));
		await page.user.click(await present("[data-radius-add]"));
		await waitFor(() =>
			assert.deepEqual(
				errorLines().filter((line) => line !== ""),
				["Radius doesn't list that machine now."],
			),
		);
		switched.release();
		// The sync on, it adds the machine itself: the refusal goes with Add.
		await present('[data-radius-in-pi="made"]');
		assert.deepEqual(errorLines(), []);
	});
});
