// The coding tools' page side (`switches.tsx`) in a page on a real server, Pi's coding tools (bash off where a case says) and
// Team below it (the browser's `web.test.ts`, ERNDL-1768). The Settings part: a switch flipped by an Editor of Pi
// switches its tool alone (`switchTool`), the switch then showing what the thing answers; a flip held back while
// another person switches another tool shows both once it lands; shown read-only even the owner can't switch. The make
// form in the add sheet at Team (the kind named in `ThingKindsView`): from the sheet's list it starts from Pi's
// switches (the one in effect above), and Override here starts from the thing it overrides; write switched off too,
// Make makes the kind with both off, also once the thing it overrides can't be read any more (the form keeps what it
// read); all on when it can't be read from the start. Agents pick their own tools (`manage`) is the switches' last
// row, flipped as a tool's switch in Settings and in the make form. At Team, Pi's coding tools' Settings face is read
// only for the owner, an editor and a guest alike: a thing from above. The browser keeps one run each of the stored switch,
// the concurrent flip, the makes and the face at Team, in the whole page.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { idOf, type ThingId } from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing, Settings, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { BY, present, worldPage } from "../../../test/world-page.tsx";
import {
	CODING_TOOLS,
	type CodingSwitch,
	type CodingTool,
	CodingToolsKind,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
} from "../contract.ts";

const LINES = '[data-tools-limit="lines"] [role="combobox"]';
const SIZE = '[data-tools-limit="bytes"] [role="combobox"]';

/** The page's reader on Pi's coding tools: the machine's owner, or Anna with that role on them (`none`: she can't read them). */
type Reader = "owner" | "editor" | "viewer" | "none";

/** The page, and Pi's coding tools. */
type Opened = ComponentPage & { readonly tools: ThingId };

/** The page the case opened. */
let last: Opened | undefined;

/** A page at `viewport` with Pi's coding tools switching off `off`, read by `reader`, an Editor of Team below Pi. */
async function open(viewport: Viewport, off: CodingSwitch[], reader: Reader): Promise<Opened> {
	const { page, tools } = await worldPage(
		{
			as: reader === "owner" ? "owner" : "editor",
			// The tools plugin's page facet contributes to the transcript's and the preferences' registries too.
			builtIns: ["things", "preferences", "transcript", "tools"],
			viewport,
		},
		async ({ pi, things, role }) => {
			const tools = (await things.placesIn(pi))
				.map((place) => idOf(CodingToolsKind, place))
				.find((id) => id !== undefined)!;
			for (const tool of off) await theirFlip({ pi, tools }, tool);
			if (reader !== "owner") {
				await role(pi, "viewer");
				await role(pi, reader, { thing: tools });
			}
			return { tools };
		},
	);
	last = Object.assign(page, { tools });
	return last;
}

/** Another person switches `tool` of Pi's coding tools off. */
const theirFlip = ({ pi, tools }: Pick<Opened, "pi" | "tools">, tool: CodingSwitch) =>
	ownerCalls(CodingToolsKind.name, { workspace: pi, thing: tools }, "switchTool", { tool, on: false });

/** Gives Anna `role` on Pi's coding tools, live. */
const setRole = ({ things, pi, person, tools }: Opened, role: "editor" | "viewer" | "none") =>
	things.setRole({ workspace: pi, thing: tools, party: { kind: "person", person }, role, source: BY, by: BY });

/** Pi's coding tools' Settings part as the things layer's host draws it at Pi (`readOnly`: shown from above). */
function Part({ of, readOnly }: { readonly of: Opened; readonly readOnly: boolean }) {
	return <ThingPart part="Settings" readOnly={readOnly} thing={of.tools} workspace={of.pi} />;
}

/** The switches as shown: each tool, whether it is on, whether it is disabled (read only). */
const shown = () =>
	[...document.querySelectorAll<HTMLElement>("[data-tools-switch]")].map((each) => [
		each.dataset.toolsSwitch,
		each.hasAttribute("data-checked"),
		each.hasAttribute("data-disabled"),
	]);

/** What every switch should show: each on unless in `off`, each switchable or read only as `editable` says. */
const expected = (editable: boolean, off: readonly CodingTool[]) =>
	CODING_TOOLS.map((tool) => [tool, !off.includes(tool), !editable]);

/** The words naming what the switches should show. */
const named = (editable: boolean, off: readonly CodingTool[]) =>
	`${editable ? "switchable" : "read only"}, off: ${off.join(", ") || "none"}`;

/** Once the switches are drawn (a part's first drawing has its mode), asserts they show as `expected` says. */
async function switchesShown(editable: boolean, off: readonly CodingTool[] = []): Promise<void> {
	await waitFor(() =>
		assert.equal(document.querySelectorAll("[data-tools-switch]").length, CODING_TOOLS.length, "the switches drawn"),
	);
	assert.deepEqual(shown(), expected(editable, off), named(editable, off));
}

/** Waits until the switches show as `expected` says (after a flip or a change of what they show). */
const switchesBecome = (editable: boolean, off: readonly CodingTool[]) =>
	waitFor(() => assert.deepEqual(shown(), expected(editable, off), named(editable, off)));

/** Flips the switch of `tool`. */
const flip = (p: Opened, tool: CodingTool) =>
	p.user.click(document.querySelector<HTMLElement>(`[data-tools-switch="${tool}"]`)!);

/** The `manage` row as shown: its words, whether it is on, whether it is disabled (read only). */
const manageShown = () => {
	const row = document.querySelector<HTMLElement>('[data-switch="manage"]');
	return [row?.closest("label")?.textContent, row?.hasAttribute("data-checked"), row?.hasAttribute("data-disabled")];
};

/** The words of the `manage` row (the harness's). */
const MANAGE_WORDS =
	"Agents pick their own toolsWhere a person made them Admin, agents can switch these tools on or off, including ones turned off here.";

/** The calls of `method` made, each its arguments. */
const calls = (p: Opened, method: string) =>
	p.calls.log.filter((call) => call.method === method).map(({ args }) => args[0]);

/** The add sheet at Team: its list, or Override here of Pi's coding tools. */
function Sheet({ of, override }: { readonly of: Opened; readonly override: boolean }) {
	return (
		<AddThing
			onAdded={() => {}}
			onClose={() => {}}
			workspace={of.team}
			{...(override ? { start: { kind: CodingToolsKind.name, overrides: of.tools } } : {})}
		/>
	);
}

/** The values a make hands on when nobody changed them: Durable's limits. */
const LIMITS = { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES };

/** Makes from the open make form, once its Make is drawn: the `makeThing` call's input. */
async function make(p: Opened): Promise<unknown> {
	await waitFor(() => assert.ok(document.querySelector("[data-things-make-go]") !== null, "Make"));
	await p.user.click(document.querySelector<HTMLElement>("[data-things-make-go]")!);
	await waitFor(() => assert.equal(calls(p, "makeThing").length, 1, "made"));
	return (calls(p, "makeThing")[0] as { readonly input: unknown }).input;
}

/** Only the open list: the dropdown also mounts hidden items for typeahead. */
async function pick(p: Opened, trigger: string, value: number) {
	await p.user.click(document.querySelector<HTMLElement>(trigger)!);
	const option = `[data-open] [data-pick-option="${value}"]`;
	await waitFor(() => assert.ok(document.querySelector(option)));
	await p.user.click(document.querySelector<HTMLElement>(option)!);
}

describe("the coding tools' page side", () => {
	// Pi's coding tools are the server's, not the case's: as they were, the server serves the next case too.
	afterEach(async () => {
		if (last === undefined) return;
		const thing = { workspace: last.pi, thing: last.tools };
		for (const tool of ["bash", "write", "manage"] as const)
			await ownerCalls(CodingToolsKind.name, thing, "switchTool", { tool, on: true });
		await ownerCalls(CodingToolsKind.name, thing, "configure", LIMITS);
		last = undefined;
	});

	it("keeps the saved limit while a pick is pending or refused, then retries just that field", async () => {
		const p = await open(DESKTOP, [], "editor");
		const first = p.calls.hold(CodingToolsKind, "configure");
		p.render(<Part of={p} readOnly={false} />);
		await switchesShown(true);
		await pick(p, LINES, 5000);
		await first.made;
		assert.equal(document.querySelector(LINES)?.textContent, "2,000 lines");
		assert.equal(document.querySelector(LINES)?.getAttribute("aria-readonly"), "true");
		await switchesShown(true);
		await pick(p, SIZE, 102400);
		await waitFor(() => assert.equal(document.querySelector(SIZE)?.textContent, "100 KB"));
		first.refuse(new Error("Limit refused"));
		await waitFor(() =>
			assert.ok(
				document.querySelector(LINES)?.closest("li")?.nextElementSibling?.querySelector("[data-error-line]"),
				"the refusal sits under Lines, before Size",
			),
		);
		assert.equal(document.querySelector(LINES)?.textContent, "2,000 lines");
		await switchesShown(true);
		await pick(p, LINES, 5000);
		await waitFor(() => assert.equal(document.querySelector(LINES)?.textContent, "5,000 lines"));
		assert.equal(document.querySelector(SIZE)?.textContent, "100 KB");
		assert.deepEqual(calls(p, "configure"), [{ maxLines: 5000 }, { maxBytes: 102400 }, { maxLines: 5000 }]);
		assert.ok(document.querySelector("[data-tools-settings] [data-error-line]") === null);
	});

	it("losing Edit dismisses an open limit picker even when Edit returns", async () => {
		const p = await open(DESKTOP, [], "editor");
		p.render(<Part of={p} readOnly={false} />);
		await switchesShown(true);
		await p.user.click(document.querySelector<HTMLElement>(LINES)!);
		await waitFor(() => assert.equal(document.querySelector(LINES)?.getAttribute("aria-expanded"), "true"));
		await setRole(p, "viewer");
		await switchesBecome(false, []);
		assert.ok(document.querySelector(LINES) === null);
		await setRole(p, "editor");
		await switchesBecome(true, []);
		assert.equal(document.querySelector(LINES)?.getAttribute("aria-expanded"), "false");
		assert.deepEqual(calls(p, "configure"), []);
	});

	it("Override here stages a size pick until Make", async () => {
		const p = await open(PHONE, [], "viewer");
		p.render(<Sheet of={p} override />);
		await switchesShown(true);
		await pick(p, SIZE, 102400);
		await waitFor(() => assert.equal(document.querySelector(SIZE)?.textContent, "100 KB"));
		assert.deepEqual(calls(p, "configure"), []);
		assert.deepEqual(await make(p), { disabled: [], ...LIMITS, maxBytes: 100 * 1024 });
	});

	// The phone's run stays in the browser: the switch stored on the real server.
	it("an Editor of Pi switches bash off at once, by its switch alone (desktop)", async () => {
		const p = await open(DESKTOP, [], "editor");
		p.render(<Part of={p} readOnly={false} />);
		await switchesShown(true);
		await flip(p, "bash");
		await waitFor(() => assert.equal(calls(p, "switchTool").length, 1, "the flip sent"));
		assert.deepEqual(calls(p, "switchTool"), [{ tool: "bash", on: false }], "bash switched off by its switch alone");
		await switchesBecome(true, ["bash"]);
	});

	it("Agents pick their own tools is the switches' last row, and an Editor of Pi switches manage off by it alone", async () => {
		const p = await open(DESKTOP, [], "editor");
		p.render(<Part of={p} readOnly={false} />);
		await switchesShown(true);
		const rows = [
			...document.querySelectorAll<HTMLElement>(
				"[data-tools-switches] [data-switch], [data-tools-switches] [data-tools-switch]",
			),
		];
		assert.equal(rows.at(-1)?.dataset.switch, "manage", "manage's row last");
		assert.deepEqual(manageShown(), [MANAGE_WORDS, true, false]);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.equal(manageShown()[1], false, "manage switched off"));
		assert.deepEqual(
			calls(p, "switchTool"),
			[{ tool: "manage", on: false }],
			"manage switched off by its switch alone",
		);
		// The flip answered: every switch can be pressed again.
		await p.loaded();
		await switchesShown(true);
	});

	// The phone's run stays in the browser: both flips kept by the real store.
	it("a flip held back while another person switches another tool shows both once it lands (desktop)", async () => {
		const p = await open(DESKTOP, [], "editor");
		p.render(<Part of={p} readOnly={false} />);
		await switchesShown(true);
		p.frames.gate("");
		await flip(p, "bash");
		await waitFor(() => assert.ok(p.frames.held().length > 0, "the flip held back"));
		await theirFlip(p, "write");
		p.frames.release();
		// Every frame the gate held went out at once, in order: once bash shows off, the server has had them all.
		await waitFor(() =>
			assert.ok(
				document.querySelector('[data-tools-switch="bash"]')?.hasAttribute("data-checked") === false,
				"bash off",
			),
		);
		assert.deepEqual(
			calls(p, "switchTool"),
			[{ tool: "bash", on: false }],
			"both flips kept: the page flips its own tool only",
		);
		await switchesBecome(true, ["write", "bash"]);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`shown read-only, the owner sees the switches and can't switch them (${look})`, async () => {
			const p = await open(viewport, [], "owner");
			p.render(<Part of={p} readOnly />);
			await switchesShown(false);
			assert.ok(document.querySelector("[data-tools-limits] button") === null);
			assert.match(document.querySelector("[data-tools-limits]")?.textContent ?? "", /2,000 lines.*50 KB/);
		});
	}

	for (const viewport of [DESKTOP, PHONE])
		it(`the make form starts all on when the thing it overrides can't be read from the start, and Make works (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const p = await open(viewport, ["bash"], "none");
			p.render(<Sheet of={p} override />);
			await waitFor(() =>
				assert.ok(
					document.querySelector('[data-tools-override-source="unavailable"]') !== null,
					"its source refused",
				),
			);
			await switchesShown(true);
			assert.deepEqual(await make(p), { disabled: [], ...LIMITS }, "made with every tool on");
		});

	// The phone's runs of the makes stay in the browser: the thing made stored on the real server.
	it("the add sheet starts coding tools from Pi's (bash off) and makes them with what its form switched off (desktop)", async () => {
		const p = await open(DESKTOP, ["bash"], "viewer");
		p.render(<Sheet of={p} override={false} />);
		// The kinds of agent tools stand under their interface's row.
		await p.user.click(await present(`[data-things-interface="${AgentTools.name}"]`));
		await waitFor(() =>
			assert.ok(document.querySelector(`[data-things-make="${CodingToolsKind.name}"]`) !== null, "the kind offered"),
		);
		await p.user.click(document.querySelector<HTMLElement>(`[data-things-make="${CodingToolsKind.name}"]`)!);
		await switchesShown(true, ["bash"]);
		await flip(p, "write");
		await switchesBecome(true, ["bash", "write"]);
		assert.deepEqual(
			await make(p),
			{ disabled: ["bash", "write"], ...LIMITS },
			"made with Pi's bash off and write off",
		);
	});

	it("the make form starts from the switches of the coding tools it overrides, and hands its own on (desktop)", async () => {
		const p = await open(DESKTOP, ["bash"], "viewer");
		p.render(<Sheet of={p} override />);
		await switchesShown(true, ["bash"]);
		assert.equal(
			document.querySelectorAll('[data-tools-switches] [role="checkbox"]').length,
			CODING_TOOLS.length + 1,
		);
		await flip(p, "write");
		await switchesBecome(true, ["bash", "write"]);
		assert.deepEqual(calls(p, "switchTool"), []);
		assert.deepEqual(
			await make(p),
			{ disabled: ["bash", "write"], ...LIMITS },
			"made with Pi's bash off and write off",
		);
	});

	it("the make form starts manage from the coding tools it overrides, and hands its flip on (desktop)", async () => {
		const p = await open(DESKTOP, ["bash", "manage"], "viewer");
		p.render(<Sheet of={p} override />);
		await switchesShown(true, ["bash"]);
		assert.deepEqual(manageShown(), [MANAGE_WORDS, false, false]);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.equal(manageShown()[1], true, "manage switched on"));
		assert.deepEqual(await make(p), { disabled: ["bash"], ...LIMITS }, "made with manage on");
	});

	// Astra, prefill review: the place going quiet while the sheet is open took the form away.
	it("the make form keeps what it read once its source can't be read any more (desktop)", async () => {
		const p = await open(DESKTOP, ["bash"], "viewer");
		p.render(<Sheet of={p} override />);
		await switchesShown(true, ["bash"]);
		await flip(p, "write");
		await switchesBecome(true, ["bash", "write"]);
		// Pi's coding tools not let in any more: the page's hold of them is denied.
		await setRole(p, "none");
		await waitFor(() =>
			assert.ok(document.querySelector('[data-tools-override-source="unavailable"]') !== null, "its source denied"),
		);
		assert.ok(
			document.querySelector("[data-tools-switches]") !== null,
			"the form kept once its source stopped answering",
		);
		assert.deepEqual(await make(p), { disabled: ["bash", "write"], ...LIMITS }, "made with the switches shown");
	});

	// The browser's `web-matrix.test.ts` keeps one run of it, the owner's on a phone.
	for (const [role, reader] of [
		["owner", "owner"],
		["editor", "editor"],
		["guest", "viewer"],
	] as const)
		it(`Pi's coding tools' Settings at Team are read only for the ${role}: a thing from above`, async () => {
			const p = await open(DESKTOP, [], reader);
			p.render(<Settings target={{ kind: "thing", workspace: p.team, thing: p.tools }} />);
			await switchesShown(false);
		});
});
