// The rail's things switch (`rail-switches.ts`) in a page: a stored page slot of the coding plugin, per person on this
// device, so a switch the person turned survives a remount (as a plugin reload remounts the rail: from page state, its
// record gone) and a page load (the page of a case that starts from the record another says is stored); the record it had
// among the layout's grids before is ignored.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { Known, remount, storageNow, storedPage } from "../../../test/stored-slots.tsx";
import { useRailSwitches } from "../rail-switches.ts";

/** `person`'s record of the switch, as the base names it. */
const recordOf = (person: PersonId) => `pi.page-slot:${person}:pi.coding.sidebar:`;

/** The switch as it shows, and a button turning it, once the page knows its person; `mount` marks which mount. */
function Switch({ mount }: { readonly mount: number }) {
	return (
		<Known>
			<Shown mount={mount} />
		</Known>
	);
}

/** The switch as it shows, and a button turning it. */
function Shown({ mount }: { readonly mount: number }) {
	const [switches, set] = useRailSwitches();
	return (
		<button data-mount={mount} data-things={switches.things} onClick={() => set({ things: "all" })} type="button">
			things
		</button>
	);
}

/** The switch as shown, once drawn. */
const shown = () => document.querySelector<HTMLElement>("[data-things]")?.dataset.things;

/** The switch in a page whose storage held `storage` before, once drawn; the person's record of it. */
async function drawn(storage?: Parameters<typeof storedPage>[0]) {
	const page = await storedPage(storage);
	page.render(<Switch mount={1} />);
	await waitFor(() => assert.ok(document.querySelector("[data-mount='1']") !== null));
	return { page, record: recordOf(page.person) };
}

describe("the rail's things switch", () => {
	it("turned, is stored per person on this device, and survives a remount from page state", async () => {
		const { page, record } = await drawn();
		assert.equal(shown(), "content");
		await page.user.click(document.querySelector<HTMLElement>("[data-things]")!);
		await waitFor(() => assert.equal(shown(), "all"));
		await waitFor(() => assert.ok(record in storageNow()));
		const { version, value } = JSON.parse(storageNow()[record]!);
		assert.deepEqual({ version, value }, { version: 1, value: { things: "all" } });
		// The record gone: what the remount shows comes from page state.
		localStorage.removeItem(record);
		await remount(page, <Switch mount={2} />);
		assert.equal(shown(), "all", "a remount finds it");
	});

	it("is read back by a page load", async () => {
		await drawn((person) => ({
			[recordOf(person)]: JSON.stringify({ version: 1, lastUse: 1, value: { things: "all" } }),
		}));
		assert.equal(shown(), "all");
	});

	const OLD = JSON.stringify({ version: 1, lastUse: 1, value: { showThings: true } });

	it("ignores the record the switch had among the layout's grids before", async () => {
		await drawn((person) => ({ [`pi.page-slot:${person}:pi.layout.grids:pi.coding.sidebar`]: OLD }));
		assert.equal(shown(), "content");
	});

	it("shows its first value over a record of the on or off switch it was (version 1)", async () => {
		await drawn((person) => ({ [recordOf(person)]: OLD }));
		assert.equal(shown(), "content");
	});
});
