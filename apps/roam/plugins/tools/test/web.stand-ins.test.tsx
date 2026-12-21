// The coding tools' page side (`switches.tsx`) on page stand-ins, Pi's coding tools (bash off where a case says) and
// Team below it (the browser's `web.test.ts`, ERNDL-1768). The Settings part: a switch flipped by an Editor of Pi
// switches its tool alone (`switchTool`), the switch then showing what the thing answers; a flip held back while
// another person switches another tool shows both once it lands; shown read-only even the owner can't switch. The make
// form in the add sheet at Team (the kind named in `ThingKindsView`): from the sheet's list it starts from Pi's
// switches (the one in effect above), and Override here starts from the thing it overrides; write switched off too,
// Make makes the kind with both off, also once the thing it overrides can't be read any more (the form keeps what it
// read); all on when it can't be read from the start. Agents pick their own tools (`manage`) is the switches' last
// row, flipped as a tool's switch in Settings and in the make form. At Team, Pi's coding tools' Settings face is read
// only for the owner, an editor and a guest alike: a thing from above. The browser keeps one run each of the stored switch, the
// concurrent flip, the makes and the face at Team, on the real server.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInCall,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { AddThing, Settings, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import {
	CODING_TOOLS,
	type CodingSwitch,
	type CodingTool,
	CodingToolsKind,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
} from "../contract.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const tools = ids.thing("tools", CodingToolsKind);
const LINES = '[data-tools-limit="lines"] [role="combobox"]';
const SIZE = '[data-tools-limit="bytes"] [role="combobox"]';

/** What a make answers: the thing made. */
const MADE = ids.thing("made", CodingToolsKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** Pi's coding tools: what they switch off, a source the case changes as another person would. */
let disabled: ReturnType<typeof standInValue<CodingSwitch[]>>;

/**
 * A page at `viewport` with Pi's coding tools switching off `off`, Anna's ticks on them `ticks` (none: she can't read
 * them; an owner of the machine when `owner`), Team below Pi where she may make the kind; a make answers the thing
 * made.
 */
async function open(
	viewport: Viewport,
	off: CodingSwitch[],
	ticks: readonly string[],
	owner = false,
	beforeConfigure?: () => Promise<void>,
): Promise<PageStandIns> {
	disabled = standInValue<CodingSwitch[]>(off);
	const lines = standInValue<number>(DEFAULT_MAX_LINES);
	const bytes = standInValue<number>(DEFAULT_MAX_BYTES);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			// The tools plugin's page facet contributes to the transcript's and the preferences' registries too.
			builtIns: ["things", "preferences", "transcript", "tools"],
			viewport,
			kinds: [CodingToolsKind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: tools, kind: CodingToolsKind.name, name: "Coding tools", ticks }],
				children: [{ workspace: team, kind: Place.name, name: "Team", makes: [CodingToolsKind.name] }],
			},
			serve: [
				// A flip lands as the store commits it: its tool alone, the others as they stand then.
				standIn(CodingToolsKind, ({ self }) => ({
					disabled: () => disabled.watch(self),
					maxLines: () => lines.watch(self),
					maxBytes: () => bytes.watch(self),
					switchTool: async ({ tool, on }) => {
						disabled.set(on ? disabled.value.filter((each) => each !== tool) : [...disabled.value, tool]);
						return disabled.value;
					},
					configure: async ({ maxLines, maxBytes }) => {
						await beforeConfigure?.();
						if (maxLines !== undefined) lines.set(maxLines);
						if (maxBytes !== undefined) bytes.set(maxBytes);
						return { maxLines: lines.value, maxBytes: bytes.value };
					},
				})),
			],
			answers: (call: StandInCall) => (call.method === "makeThing" ? { kind: "thing", thing: MADE } : undefined),
		},
		context,
	);
	return page;
}

/** Pi's coding tools' Settings part as the things layer's host draws it at Pi (`readOnly`: shown from above). */
function Part({ readOnly }: { readonly readOnly: boolean }) {
	return <ThingPart part="Settings" readOnly={readOnly} thing={tools} workspace={pi} />;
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
const flip = (p: PageStandIns, tool: CodingTool) =>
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
const calls = (p: PageStandIns, method: string) =>
	p.log.calls.filter((call) => call.method === method).map((call) => call.args);

/** The add sheet at Team: its list, or Override here of Pi's coding tools. */
function Sheet({ override }: { readonly override: boolean }) {
	return (
		<AddThing
			onAdded={() => {}}
			onClose={() => {}}
			workspace={team}
			{...(override ? { start: { kind: CodingToolsKind.name, overrides: tools } } : {})}
		/>
	);
}

/** The values a make hands on when nobody changed them: Durable's limits. */
const LIMITS = { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES };

/** Makes from the open make form, once its Make is drawn: the `makeThing` call's input. */
async function make(p: PageStandIns): Promise<unknown> {
	await waitFor(() => assert.ok(document.querySelector("[data-things-make-go]") !== null, "Make"));
	await p.user.click(document.querySelector<HTMLElement>("[data-things-make-go]")!);
	await waitFor(() => assert.equal(calls(p, "makeThing").length, 1, "made"));
	return (calls(p, "makeThing")[0] as { readonly input: unknown }).input;
}

/** Only the open list: the dropdown also mounts hidden items for typeahead. */
async function pick(p: PageStandIns, trigger: string, value: number) {
	await p.user.click(document.querySelector<HTMLElement>(trigger)!);
	const option = `[data-open] [data-pick-option="${value}"]`;
	await waitFor(() => assert.ok(document.querySelector(option)));
	await p.user.click(document.querySelector<HTMLElement>(option)!);
}

describe("the coding tools' page side on stand-ins", () => {
	it("keeps the saved limit while a pick is pending or refused, then retries just that field", async () => {
		const first = Promise.withResolvers<void>();
		let attempt = 0;
		const p = await open(DESKTOP, [], ["read", "edit"], false, async () => {
			if (++attempt === 1) await first.promise;
		});
		p.render(<Part readOnly={false} />);
		await switchesShown(true);
		await pick(p, LINES, 5000);
		await waitFor(() => assert.equal(attempt, 1));
		assert.equal(document.querySelector(LINES)?.textContent, "2,000 lines");
		assert.equal(document.querySelector(LINES)?.getAttribute("aria-readonly"), "true");
		await switchesShown(true);
		await pick(p, SIZE, 102400);
		await waitFor(() => assert.equal(document.querySelector(SIZE)?.textContent, "100 KB"));
		first.reject(new Error("Limit refused"));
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
		assert.deepEqual(p.errors, []);
	});

	it("losing Edit dismisses an open limit picker even when Edit returns", async () => {
		const p = await open(DESKTOP, [], ["read", "edit"]);
		p.render(<Part readOnly={false} />);
		await switchesShown(true);
		await p.user.click(document.querySelector<HTMLElement>(LINES)!);
		await waitFor(() => assert.equal(document.querySelector(LINES)?.getAttribute("aria-expanded"), "true"));
		p.behavior.setTicks(tools, ["read"]);
		await switchesBecome(false, []);
		assert.ok(document.querySelector(LINES) === null);
		p.behavior.setTicks(tools, ["read", "edit"]);
		await switchesBecome(true, []);
		assert.equal(document.querySelector(LINES)?.getAttribute("aria-expanded"), "false");
		assert.deepEqual(calls(p, "configure"), []);
		assert.deepEqual(p.errors, []);
	});

	it("Override here stages a size pick until Make", async () => {
		const p = await open(PHONE, [], ["read"]);
		p.render(<Sheet override />);
		await switchesShown(true);
		await pick(p, SIZE, 102400);
		await waitFor(() => assert.equal(document.querySelector(SIZE)?.textContent, "100 KB"));
		assert.deepEqual(calls(p, "configure"), []);
		assert.deepEqual(await make(p), { disabled: [], ...LIMITS, maxBytes: 100 * 1024 });
		assert.deepEqual(p.errors, []);
	});

	// The phone's run stays in the browser: the switch stored on the real server.
	it("an Editor of Pi switches bash off at once, by its switch alone (desktop)", async () => {
		const p = await open(DESKTOP, [], ["read", "edit"]);
		p.render(<Part readOnly={false} />);
		await switchesShown(true);
		await flip(p, "bash");
		await waitFor(() => assert.equal(calls(p, "switchTool").length, 1, "the flip sent"));
		assert.deepEqual(calls(p, "switchTool"), [{ tool: "bash", on: false }], "bash switched off by its switch alone");
		await switchesBecome(true, ["bash"]);
		assert.deepEqual(p.errors, []);
	});

	it("Agents pick their own tools is the switches' last row, and an Editor of Pi switches manage off by it alone", async () => {
		const p = await open(DESKTOP, [], ["read", "edit"]);
		p.render(<Part readOnly={false} />);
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
		await switchesShown(true);
		assert.deepEqual(p.errors, []);
	});

	// The phone's run stays in the browser: both flips kept by the real store.
	it("a flip held back while another person switches another tool shows both once it lands (desktop)", async () => {
		const p = await open(DESKTOP, [], ["read", "edit"]);
		p.render(<Part readOnly={false} />);
		await switchesShown(true);
		p.frames.gate("");
		await flip(p, "bash");
		await waitFor(() => assert.ok(p.frames.held().length > 0, "the flip held back"));
		disabled.set(["write"]);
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
		assert.deepEqual(p.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`shown read-only, the owner sees the switches and can't switch them (${look})`, async () => {
			const p = await open(viewport, [], ["read", "edit"]);
			p.render(<Part readOnly />);
			await switchesShown(false);
			assert.ok(document.querySelector("[data-tools-limits] button") === null);
			assert.match(document.querySelector("[data-tools-limits]")?.textContent ?? "", /2,000 lines.*50 KB/);
			assert.deepEqual(p.errors, []);
		});
	}

	for (const viewport of [DESKTOP, PHONE])
		it(`the make form starts all on when the thing it overrides can't be read from the start, and Make works (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const p = await open(viewport, ["bash"], []);
			p.render(<Sheet override />);
			await waitFor(() =>
				assert.ok(
					document.querySelector('[data-tools-override-source="unavailable"]') !== null,
					"its source refused",
				),
			);
			await switchesShown(true);
			assert.deepEqual(await make(p), { disabled: [], ...LIMITS }, "made with every tool on");
			assert.deepEqual(p.errors, []);
		});

	// The phone's runs of the makes stay in the browser: the thing made stored on the real server.
	it("the add sheet starts coding tools from Pi's (bash off) and makes them with what its form switched off (desktop)", async () => {
		const p = await open(DESKTOP, ["bash"], ["read"]);
		p.render(<Sheet override={false} />);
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
		assert.deepEqual(p.errors, []);
	});

	it("the make form starts from the switches of the coding tools it overrides, and hands its own on (desktop)", async () => {
		const p = await open(DESKTOP, ["bash"], ["read"]);
		p.render(<Sheet override />);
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
		assert.deepEqual(p.errors, []);
	});

	it("the make form starts manage from the coding tools it overrides, and hands its flip on (desktop)", async () => {
		const p = await open(DESKTOP, ["bash", "manage"], ["read"]);
		p.render(<Sheet override />);
		await switchesShown(true, ["bash"]);
		assert.deepEqual(manageShown(), [MANAGE_WORDS, false, false]);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.equal(manageShown()[1], true, "manage switched on"));
		assert.deepEqual(await make(p), { disabled: ["bash"], ...LIMITS }, "made with manage on");
		assert.deepEqual(p.errors, []);
	});

	// Astra, prefill review: the place going quiet while the sheet is open took the form away.
	it("the make form keeps what it read once its source can't be read any more (desktop)", async () => {
		const p = await open(DESKTOP, ["bash"], ["read"]);
		p.render(<Sheet override />);
		await switchesShown(true, ["bash"]);
		await flip(p, "write");
		await switchesBecome(true, ["bash", "write"]);
		// Pi's coding tools not let in any more: the page's hold of them is denied.
		p.behavior.setTicks(tools, []);
		await waitFor(() =>
			assert.ok(document.querySelector('[data-tools-override-source="unavailable"]') !== null, "its source denied"),
		);
		assert.ok(
			document.querySelector("[data-tools-switches]") !== null,
			"the form kept once its source stopped answering",
		);
		assert.deepEqual(await make(p), { disabled: ["bash", "write"], ...LIMITS }, "made with the switches shown");
		assert.deepEqual(p.errors, []);
	});

	// The browser's `web-matrix.test.ts` keeps one run of it, the owner's on a phone.
	for (const [role, ticks, owner] of [
		["owner", ["read", "edit"], true],
		["editor", ["read", "edit"], false],
		["guest", ["read"], false],
	] as const)
		it(`Pi's coding tools' Settings at Team are read only for the ${role}: a thing from above`, async () => {
			const p = await open(DESKTOP, [], ticks, owner);
			p.render(<Settings target={{ kind: "thing", workspace: team, thing: tools }} />);
			await switchesShown(false);
			assert.deepEqual(p.errors, []);
		});
});
