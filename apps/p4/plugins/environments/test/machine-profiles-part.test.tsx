// A machine's shell for commands in its Settings on page stand-ins (`machine-profiles-part.tsx`), the machine's
// `MachineProfiles` served by the test. Pins: the machine's default comes first, named by the profile it is, and is
// checked while nothing is chosen; picking a profile sends it and checks it; the default undoes the pick; a profile
// chosen that the machine no longer lists still shows, checked, so the person sees why; read only, nothing is picked;
// a list that failed says why, with Look again, which asks the machine again.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInValue,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import {
	type MachineId,
	MachineProfiles,
	type ProfilesRead,
	type TerminalProfile,
	type TerminalProfiles,
} from "../contract.ts";
import { MachineProfilesPart } from "../machine-profiles-part.tsx";

const pi = ids.workspace("pi");
const machine = "m1" as MachineId;

/** A profile named `name` at `/bin/<name>`. */
const profile = (name: string): TerminalProfile => ({
	id: `/bin/${name}`,
	name,
	language: name,
});

const BASH = profile("bash");
const ZSH = profile("zsh");
const LISTED: TerminalProfiles = { profiles: [BASH, ZSH], execution: BASH.id, interactive: ZSH.id, complete: true };

/** What the test's `MachineProfiles` keeps: the choice, the list, and the calls it got. */
type Served = {
	readonly chosen: StandInValue<TerminalProfile | null>;
	readonly listed: StandInValue<ProfilesRead>;
	readonly chosenCalls: (string | null)[];
	refreshes: number;
};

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

/** A page serving `MachineProfiles` with `chosen` and `listed` first; what it keeps. */
async function open(chosen: TerminalProfile | null, listed: ProfilesRead): Promise<Served> {
	const served: Served = {
		chosen: standInValue<TerminalProfile | null>(chosen),
		listed: standInValue<ProfilesRead>(listed),
		chosenCalls: [],
		refreshes: 0,
	};
	const standIn: StandIn = {
		serve: (host) =>
			host.serve(
				MachineProfiles,
				(_params, _principal, _admitted, self) => ({
					chosen: served.chosen.watch(self),
					listed: served.listed.watch(self),
					refresh: async () => {
						served.refreshes++;
						served.listed.set({ kind: "found", profiles: LISTED });
						return null;
					},
					execution: async () => null,
					choose: async ({ profile }) => {
						served.chosenCalls.push(profile);
						served.chosen.set(LISTED.profiles.find((each) => each.id === profile) ?? null);
						return null;
					},
				}),
				{ admit: () => constant(allow({ kind: ids.kind("test.box") })) },
			),
	};
	page = await pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things"],
			serve: [standIn],
		},
		context,
	);
	return served;
}

/** The row of profile `id` (`""`: the machine's default), once drawn. */
function rowOf(id: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-machine-profile="${id}"]`);
		assert.ok(found !== null, `the row of ${id || "the default"}`);
		return found;
	});
}

/** Whether `row` is the one checked. */
function checked(row: HTMLElement): boolean {
	return row.closest("[aria-current='true']") !== null || row.getAttribute("aria-current") === "true";
}

describe("a machine's shell for commands", () => {
	it("checks the machine's default, named by its profile, until a pick, which the default undoes", async () => {
		const served = await open(null, { kind: "found", profiles: LISTED });
		page!.render(<MachineProfilesPart machine={machine} readOnly={false} workspace={pi} />);
		const fallback = await rowOf("");
		assert.match(fallback.textContent ?? "", /The machine's default \(bash\)/);
		await waitFor(() => assert.ok(checked(fallback)));
		await page!.user.click(await rowOf(ZSH.id));
		await waitFor(() => assert.deepEqual(served.chosenCalls, [ZSH.id]));
		await waitFor(async () => assert.ok(checked(await rowOf(ZSH.id))));
		await page!.user.click(await rowOf(""));
		await waitFor(() => assert.deepEqual(served.chosenCalls, [ZSH.id, null]));
	});

	it("shows a profile chosen that the machine no longer lists, checked", async () => {
		const gone = profile("fish");
		await open(gone, { kind: "found", profiles: LISTED });
		page!.render(<MachineProfilesPart machine={machine} readOnly={false} workspace={pi} />);
		const missing = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-machine-profile-missing="${gone.id}"]`);
			assert.ok(found !== null);
			return found;
		});
		assert.match(missing.textContent ?? "", /fish.*Not found on the machine now/);
	});

	it("picks nothing read only", async () => {
		const served = await open(null, { kind: "found", profiles: LISTED });
		page!.render(<MachineProfilesPart machine={machine} readOnly={true} workspace={pi} />);
		await page!.user.click(await rowOf(ZSH.id));
		await rowOf(BASH.id);
		assert.deepEqual(served.chosenCalls, []);
	});

	it("says why a list failed, and Look again asks the machine again", async () => {
		const served = await open(null, { kind: "failed", details: "the machine is away" });
		page!.render(<MachineProfilesPart machine={machine} readOnly={false} workspace={pi} />);
		const again = await waitFor(() => {
			assert.match(document.body.textContent ?? "", /the machine is away/);
			const found = document.querySelector<HTMLElement>("[data-machine-profiles-refresh]");
			assert.ok(found !== null);
			return found;
		});
		await page!.user.click(again);
		await rowOf(ZSH.id);
		assert.equal(served.refreshes, 1);
	});
});
