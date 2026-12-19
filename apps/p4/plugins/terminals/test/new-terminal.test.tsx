// New at the top of the Terminals pane's list on page stand-ins (`new-terminal.tsx`), the session's machine's
// `MachineProfiles` served by the test. Pins: with more than one shell on the session's machine, New's menu offers each
// by name, and picking one opens a terminal there in it, which + then opens there on this device; + names no shell
// before a pick (the machine's shell for terminals), nor once the machine's complete list lacks the shell picked; with one
// shell or none, and no other machine, New has no menu.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { MachineId, ProfilesRead, TerminalProfile } from "@earendil-works/p4/v1/environments";
import { MachineProfiles } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInValue,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { NewButton } from "../new-terminal.tsx";
import type { TerminalPlace } from "../own.ts";
import type { PaneControls } from "../pane-controls.ts";

const pi = ids.workspace("pi");
const session = ids.session("s1");
const machine = "m1" as MachineId;
const location = { machine, folder: ids.folder("/work") };

/** A profile named `name` at `/bin/<name>`. */
const profile = (name: string): TerminalProfile => ({
	id: `/bin/${name}`,
	name,
	language: name,
});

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

/** The pane's controls for a session working at `location`, the only machine; each open recorded in `opened`. */
function controlsFor(opened: (readonly [TerminalPlace, string | undefined])[]): PaneControls {
	return {
		session,
		where: { kind: "somewhere", location },
		machines: [{ machine, name: "Box", sortName: "box", usable: true, agentsWork: true, status: "ready" }],
		pending: false,
		open: (at, chosen) => void opened.push([at, chosen]),
		show: () => {},
		kill: () => {},
		again: () => {},
	};
}

/** A page whose machine lists `profiles` (changed through what it answers). */
async function open(profiles: readonly TerminalProfile[]): Promise<StandInValue<ProfilesRead>> {
	const listed = standInValue<ProfilesRead>({
		kind: "found",
		profiles: {
			profiles: [...profiles],
			execution: profiles[0]?.id ?? "",
			interactive: profiles[0]?.id ?? "",
			complete: true,
		},
	});
	const served: StandIn = {
		serve: (host) =>
			host.serve(
				MachineProfiles,
				(_params, _principal, _admitted, self) => ({
					chosen: standInValue({ commands: null, terminals: null }).watch(self),
					listed: listed.watch(self),
					refresh: async () => null,
					execution: async () => null,
					terminal: async () => null,
					choose: async () => null,
				}),
				{ admit: () => constant(allow({ kind: ids.kind("test.box") })) },
			),
	};
	page = await pageStandIns(
		{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, serve: [served] },
		context,
	);
	return listed;
}

/** The element `selector` finds, once drawn. */
function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, selector);
		return found;
	});
}

describe("New's shells", () => {
	it("offers each shell of the session's machine, and opens a terminal there in the one picked", async () => {
		const zsh = profile("zsh");
		await open([profile("bash"), zsh]);
		const opened: (readonly [TerminalPlace, string | undefined])[] = [];
		page!.render(<NewButton controls={controlsFor(opened)} />);
		const menu = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-terminals-new-on]");
			assert.ok(found !== null, "New's menu");
			return found;
		});
		await page!.user.click(menu);
		const item = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-terminals-new-profile="${zsh.id}"]`);
			assert.ok(found !== null, "zsh's item");
			return found;
		});
		assert.equal(item.textContent, "zsh");
		await page!.user.click(item);
		assert.deepEqual(opened, [[location, zsh.id]]);
	});

	it("opens with + the shell picked last, on this device, until the machine's complete list lacks it", async () => {
		const bash = profile("bash");
		const zsh = profile("zsh");
		const listed = await open([bash, zsh]);
		const opened: (readonly [TerminalPlace, string | undefined])[] = [];
		page!.render(<NewButton controls={controlsFor(opened)} />);
		await page!.user.click(await drawn("[data-terminals-new]"));
		await page!.user.click(await drawn("[data-terminals-new-on]"));
		await page!.user.click(await drawn(`[data-terminals-new-profile="${zsh.id}"]`));
		await page!.user.click(await drawn("[data-terminals-new]"));
		/** Sets the machine's list to `profiles`, `complete` or not, and waits until the menu shows `shown`. */
		const relist = async (profiles: readonly TerminalProfile[], complete: boolean, shown: string) => {
			listed.set({
				kind: "found",
				profiles: { profiles: [...profiles], execution: bash.id, interactive: bash.id, complete },
			});
			await page!.user.click(await drawn("[data-terminals-new-on]"));
			await drawn(`[data-terminals-new-profile="${shown}"]`);
			await page!.user.keyboard("{Escape}");
		};
		// Not listed while the machine still looks (a WSL distribution comes later): still the one picked.
		await relist([bash, profile("fish")], false, "/bin/fish");
		await page!.user.click(await drawn("[data-terminals-new]"));
		// The complete list lacks it: gone, so the machine's shell for terminals.
		await relist([bash, profile("ksh")], true, "/bin/ksh");
		await page!.user.click(await drawn("[data-terminals-new]"));
		assert.deepEqual(opened, [
			[location, undefined],
			[location, zsh.id],
			[location, zsh.id],
			[location, zsh.id],
			[location, undefined],
		]);
	});

	it("has no menu with one shell and no other machine", async () => {
		await open([profile("bash")]);
		page!.render(<NewButton controls={controlsFor([])} />);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-new]") !== null, "New"));
		assert.ok(document.querySelector("[data-terminals-new-on]") === null, "no menu");
	});
});
