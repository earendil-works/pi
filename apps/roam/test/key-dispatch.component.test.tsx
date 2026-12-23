// The key dispatcher in a page, by real key presses (`src/api/v1/web/key-dispatch.ts`), on the commands probe's page
// (`test/plugins/commands-probe/`: Anna's changes, the scopes a page has), one case per trace the base alone shows
// (target §21, "Commands and keys"): on a Mac Cmd+T in a session's composer runs New terminal in that session, the default
// Anna removed and a view handling nothing leave the key to the browser, the right pane's focus runs the right session's,
// nothing focused starts at the main scope, Cmd+K in a terminal runs its Clear and in the composer the page's menu; off a
// Mac Ctrl+R and Ctrl+_ (Ctrl+Shift+-) in a terminal are the terminal's (control keys) while Ctrl+Shift+K, Ctrl+- and Ctrl+=
// reach the page's commands, and on a Mac a control key bound to a page's command (Anna's Ctrl+L) is the terminal's
// too; a sheet's Cmd+Enter runs its save, Cmd+T over it nothing (the sheet is modal), Cmd+K the menu; the kiosk switch leaves no page-level command.
// Then the mechanisms: where a press starts (an open popover that took no focus, a popup drawing no scope), leaving a key
// alone (an element handled it, an input method, a plain key in a field, a frame), a plain key's command in a list, two
// steps (pending with its hint, completed, cancelled by Escape, also one a key ends in, by a click, by a focus change
// to an element or the body, by a change of the rules; a plain second step in a field the field's; a two-step key not
// on the walk or with refused args holding back no one-step key; a second step's control key in a terminal taken),
// repeats, args refused, a page answered to the command menu, a failed command told to it (a rejection, a page
// action's failed result), the key log's lines, and the details built only for it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import {
	bindingsOf,
	Commands,
	type DeclaredCommands,
	KeyRules,
	type KeyRulesValue,
} from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect } from "react";
import { decide } from "../src/api/v1/web/key-dispatch.ts";
import { scopesOf } from "../src/api/v1/web/scope-walk.ts";
import { CommandsProbe, type Shows, seen } from "./plugins/commands-probe/probe.tsx";
import commandsProbe from "./plugins/commands-probe/web.tsx";

let page: ComponentPage;

/** The probe showing `shows` on a Mac (`apple`) or elsewhere (`kiosk`: the page-level commands off), handlers mounted. */
async function opened(shows: Shows, apple: boolean, kiosk = false, expectErrors?: string): Promise<ComponentPage> {
	page = await componentPage({
		builtIns: [],
		facets: [{ name: "commands-probe", facet: commandsProbe }],
		...(expectErrors === undefined ? {} : { expectErrors }),
	});
	// The device's platform as a browser says it: read at each press.
	Object.defineProperty(navigator, "platform", { value: apple ? "MacIntel" : "Win32", configurable: true });
	page.render(
		<>
			<Registries />
			<CommandsProbe shows={shows} kiosk={kiosk} />
		</>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-open-bare]") !== null, "the probe drawn"));
	return page;
}

/** The declarations and the rules the page has, for a case calling `decide` itself. */
const probed: { commands: DeclaredCommands | undefined; rules: KeyRulesValue | undefined } = {
	commands: undefined,
	rules: undefined,
};

/** Keeps the page's declarations and rules in `probed`. */
function Registries() {
	const commands = useRegistry(Commands);
	const rules = useRegistry(KeyRules);
	useLayoutEffect(() => {
		probed.commands = commands;
		probed.rules = rules;
	});
	return null;
}

/** A key press's fields: its key, its place, the modifiers held. */
type Press = { readonly key: string; readonly code: string } & Partial<
	Pick<KeyboardEventInit, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">
>;

/**
 * Presses `keys` with the focus on `selector`'s element (none: nothing focused), `times` over while held (then
 * repeats), and answers the last press's event.
 */
async function press(selector: string | null, keys: Press, times = 1): Promise<KeyboardEvent> {
	const target = selector === null ? document.body : document.querySelector<HTMLElement>(selector);
	if (target === null) assert.fail(`${selector} is not drawn`);
	if (selector === null) (document.activeElement as HTMLElement | null)?.blur();
	else target.focus();
	const pressed: KeyboardEvent[] = [];
	const heard = (event: KeyboardEvent) => pressed.push(event);
	window.addEventListener("keydown", heard, { capture: true });
	const held = MODIFIERS.filter(([field]) => keys[field] === true).map(([, name]) => name);
	const [down, up] = [held.map((name) => `{${name}>}`), held.map((name) => `{/${name}}`)];
	await page.user.keyboard(`${down.join("")}[${keys.code}>${times}/]${up.join("")}`);
	window.removeEventListener("keydown", heard, { capture: true });
	const event = pressed.at(-1)!;
	assert.equal(event.code, keys.code);
	return event;
}

const MODIFIERS = [
	["metaKey", "Meta"],
	["ctrlKey", "Control"],
	["altKey", "Alt"],
	["shiftKey", "Shift"],
] as const;

/** The last decision the key log was told. */
function decided() {
	const decision = seen.decisions.at(-1);
	if (decision === undefined) assert.fail("no decision logged");
	return decision;
}

const T = { key: "t", code: "KeyT" } as const;
const K = { key: "k", code: "KeyK" } as const;

describe("the traces, on a Mac", () => {
	it("Cmd+T in a session's composer runs New terminal in that session: the composer's scope has none, the session has", async () => {
		await opened("panes", true);
		const event = await press('[data-composer="left"]', { ...T, metaKey: true });
		assert.deepEqual(seen.ran, ["new-terminal left"]);
		assert.ok(event.defaultPrevented, "the dispatcher took it");
	});

	it("Cmd+Shift+T, the default Anna removed, is bound to nothing: the browser gets it", async () => {
		await opened("panes", true);
		const event = await press('[data-composer="left"]', { ...T, metaKey: true, shiftKey: true });
		assert.deepEqual([seen.ran, event.defaultPrevented], [[], false]);
		const decision = decided();
		assert.equal(decision.kind === "went-on" && decision.why, "unbound");
	});

	it("Cmd+T in a notes view: bound, nobody on the walk handles it, the browser gets it", async () => {
		await opened("notes", true);
		const event = await press("[data-notes-title]", { ...T, metaKey: true });
		assert.deepEqual([seen.ran, event.defaultPrevented], [[], false]);
		const decision = decided();
		assert.equal(decision.kind === "went-on" && decision.why, "nobody");
		assert.deepEqual(decision.kind === "went-on" && decision.press.walked, ["view notes", "main", "page"]);
	});

	it("two sessions in panes, the focus in the right one: Cmd+T opens the terminal in the right session", async () => {
		await opened("panes", true);
		await press('[data-button="right"]', { ...T, metaKey: true });
		assert.deepEqual(seen.ran, ["new-terminal right"]);
	});

	it("nothing focused: the walk starts at the main scope, the main area", async () => {
		await opened("session", true);
		await press(null, { ...T, metaKey: true });
		assert.deepEqual(seen.ran, ["new-terminal session"]);
		const decision = decided();
		assert.deepEqual(decision.kind === "run" && decision.press.walked.slice(0, 1), ["main"]);
	});

	it("Cmd+K in a terminal runs its Clear (Anna's); in the composer the page-level menu", async () => {
		await opened("session", true);
		await press('[data-terminal="session"]', { ...K, metaKey: true });
		await press('[data-composer="session"]', { ...K, metaKey: true });
		assert.deepEqual(seen.ran, ["clear session", "open"]);
		const decision = decided();
		assert.deepEqual(decision.kind === "run" && decision.press.bound, [
			"roam-test-commands-probe.clear",
			"roam-test-commands-probe.open",
		]);
	});

	it("a sheet over a session: Cmd+Enter runs its save, Cmd+T nothing (modal), Cmd+K the menu", async () => {
		// A modal scope of its own, as a sheet's frame draws (`SheetFrame`'s: `plugins/things/test/sheet-frame.test.tsx`).
		await opened("session", true);
		await page.user.click(document.querySelector("[data-open-modal]")!);
		await waitFor(() => assert.ok(document.querySelector('[data-field="modal"]') !== null, "the sheet drawn"));
		await press('[data-field="modal"]', { key: "Enter", code: "Enter", metaKey: true });
		const tee = await press('[data-field="modal"]', { ...T, metaKey: true });
		await press('[data-field="modal"]', { ...K, metaKey: true });
		assert.deepEqual(seen.ran, ["save modal", "open"]);
		assert.equal(tee.defaultPrevented, false, "Cmd+T goes on to the browser");
	});

	it("Cmd+K with the page-level commands off (an app keeping the reader in): nothing; the app's own still run", async () => {
		await opened("session", true, true);
		const event = await press('[data-composer="session"]', { ...K, metaKey: true });
		await press('[data-composer="session"]', { ...T, metaKey: true });
		assert.deepEqual(
			[seen.ran, event.defaultPrevented],
			[["new-terminal session"], false],
			"no page-level command runs while switched off",
		);
	});

	it("Cmd+R in a terminal on a Mac: no control key, the page's reload runs", async () => {
		await opened("session", true);
		await press('[data-terminal="session"]', { key: "r", code: "KeyR", metaKey: true });
		assert.deepEqual([seen.ran, seen.typed], [["reload"], []]);
	});

	it("Ctrl+L in a terminal on a Mac is the terminal's though Anna bound it to reload; reload runs outside it", async () => {
		await opened("session", true);
		await press('[data-terminal="session"]', { key: "l", code: "KeyL", ctrlKey: true });
		assert.deepEqual([seen.ran, seen.typed], [[], ["session:l"]], "the terminal keeps the control key");
		await press('[data-composer="session"]', { key: "l", code: "KeyL", ctrlKey: true });
		assert.deepEqual(seen.ran, ["reload"]);
	});

	it("Cmd+Shift+K on a Mac runs nothing: the menu's second key is for other devices", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { ...K, metaKey: true, shiftKey: true });
		assert.deepEqual(seen.ran, []);
	});
});

describe("control keys in a terminal, off a Mac", () => {
	it("Ctrl+R in a terminal is the terminal's: no command takes it, its shell gets it", async () => {
		await opened("session", false);
		const event = await press('[data-terminal="session"]', { key: "r", code: "KeyR", ctrlKey: true });
		assert.deepEqual(
			[seen.ran, seen.typed, event.defaultPrevented],
			[[], ["session:r"], true],
			"the terminal keeps Ctrl+R",
		);
		const decision = decided();
		assert.equal(decision.kind === "left" && decision.why, "element", "the terminal handled it");
	});

	it("Ctrl+Shift+K in a terminal (no control key) opens the menu; Ctrl+K is the terminal's own Clear", async () => {
		await opened("session", false);
		await press('[data-terminal="session"]', { ...K, ctrlKey: true, shiftKey: true });
		await press('[data-terminal="session"]', { ...K, ctrlKey: true });
		assert.deepEqual(
			[seen.ran, seen.typed],
			[["open", "clear session"], []],
			"Ctrl+Shift+K in a terminal opens the menu",
		);
	});

	it("Ctrl+= in a terminal types no control character: the page's bigger text runs", async () => {
		await opened("session", false);
		await press('[data-terminal="session"]', { key: "=", code: "Equal", ctrlKey: true });
		assert.deepEqual([seen.ran, seen.typed], [["bigger"], []]);
	});

	it("Ctrl+Shift+- types Ctrl+_ (a shell's undo): the terminal's; Ctrl+- and outside it, the page's smaller text", async () => {
		await opened("session", false);
		await press('[data-terminal="session"]', { key: "_", code: "Minus", ctrlKey: true, shiftKey: true });
		assert.deepEqual([seen.ran, seen.typed], [[], ["session:_"]], "the terminal keeps Ctrl+_");
		await press('[data-terminal="session"]', { key: "-", code: "Minus", ctrlKey: true });
		await press('[data-composer="session"]', { key: "_", code: "Minus", ctrlKey: true, shiftKey: true });
		assert.deepEqual(seen.ran, ["smaller", "smaller"]);
	});

	it("takes a second step's control key in a terminal: Alt+K then Ctrl+R completes the page's key there too", async () => {
		await opened("session", false);
		await press('[data-terminal="session"]', { key: "k", code: "KeyK", altKey: true });
		await press('[data-terminal="session"]', { key: "r", code: "KeyR", ctrlKey: true });
		assert.deepEqual([seen.ran, seen.typed], [["kept-chord"], []], "the key started stays the page's");
	});

	it("Ctrl+R outside a terminal runs the page's reload", async () => {
		await opened("session", false);
		await press('[data-composer="session"]', { key: "r", code: "KeyR", ctrlKey: true });
		assert.deepEqual(seen.ran, ["reload"]);
	});
});

describe("where a press starts", () => {
	it("with a popover open that took no focus, at the popover: its save runs, the view under it gets nothing", async () => {
		await opened("session", true);
		await page.user.click(document.querySelector("[data-open-popover]")!);
		await waitFor(() => assert.ok(document.querySelector('[data-field="popover"]') !== null, "the popover drawn"));
		await press('[data-button="session"]', { key: "Enter", code: "Enter", metaKey: true });
		await press('[data-button="session"]', { ...T, metaKey: true });
		await press('[data-button="session"]', { ...K, metaKey: true });
		assert.deepEqual(seen.ran, ["save popover", "open"]);
	});

	it("with a popup open that draws no scope, at the page-level scope", async () => {
		await opened("session", true);
		await page.user.click(document.querySelector("[data-open-bare]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-bare-popup]") !== null, "the popup drawn"));
		await press('[data-composer="session"]', { ...T, metaKey: true });
		await press('[data-composer="session"]', { ...K, metaKey: true });
		assert.deepEqual(seen.ran, ["open"], "the view under the popup gets nothing");
		await page.user.click(document.querySelector("[data-open-bare]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-bare-popup]") === null, "the popup closed"));
		await press('[data-composer="session"]', { ...T, metaKey: true });
		assert.deepEqual(seen.ran, ["open", "new-terminal session"]);
	});
});

describe("leaving a key alone", () => {
	it("leaves a key an element handled, an input method's, and a plain key in a field; takes a plain key elsewhere", async () => {
		await opened("notes", true);
		const handled = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...T, metaKey: true });
		handled.preventDefault();
		document.querySelector("[data-notes-title]")!.dispatchEvent(handled);
		document
			.querySelector("[data-notes-title]")!
			.dispatchEvent(
				new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...K, metaKey: true, isComposing: true }),
			);
		const typed = await press("[data-notes-title]", { key: "Backspace", code: "Backspace" });
		assert.deepEqual(
			seen.decisions.map((decision) => decision.kind === "left" && decision.why),
			["element", "input-method", "field"],
			"the first step leaves them alone",
		);
		assert.equal(typed.defaultPrevented, false, "Backspace deletes a character in the field");
		await press("[data-notes-title]", { key: "a", code: "KeyA" });
		const [first, second] = seen.decisions.slice(-2);
		assert.ok(first === second, "typing stops at the first step: one constant decision, nothing made");
		const row = await press("[data-note-row]", { key: "Backspace", code: "Backspace" });
		assert.deepEqual([seen.ran, row.defaultPrevented], [["delete"], true]);
	});

	it("leaves a key pressed with the focus in a frame", async () => {
		await opened("session", true);
		const frame = document.createElement("iframe");
		document.body.append(frame);
		frame.focus();
		const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...T, metaKey: true });
		document.body.dispatchEvent(event);
		assert.deepEqual([seen.ran, event.defaultPrevented], [[], false]);
		const decision = decided();
		assert.equal(decision.kind === "left" && decision.why, "frame");
		frame.remove();
	});

	it("builds a press's details only while a key log follows, and a press bound to nothing once", async () => {
		await opened("session", true);
		document.querySelector<HTMLElement>('[data-button="session"]')!.focus();
		const input = {
			commands: probed.commands,
			rules: probed.rules,
			scopes: scopesOf(window),
			pending: undefined,
			apple: true,
			focused: document.activeElement,
			traced: false,
		};
		const bound = decide(new KeyboardEvent("keydown", { ...T, metaKey: true }), input);
		assert.deepEqual(bound.kind === "run" && [bound.press.key, bound.press.walked], ["", []], "no details untraced");
		const unbound = () => decide(new KeyboardEvent("keydown", { key: "q", code: "KeyQ", metaKey: true }), input);
		const first = unbound();
		assert.ok(first === unbound(), "one decision for a press bound to nothing");
		const traced = decide(new KeyboardEvent("keydown", { ...T, metaKey: true }), { ...input, traced: true });
		assert.equal(traced.kind === "run" && traced.press.key, "mod+t", "the details while traced");
	});

	it("leaves Enter in the composer to the composer, which sends only on Anna's Cmd+Enter (`useKeyMatch`)", async () => {
		await opened("session", true);
		const enter = await press('[data-composer="session"]', { key: "Enter", code: "Enter" });
		await press('[data-composer="session"]', { key: "Enter", code: "Enter", metaKey: true });
		assert.deepEqual([seen.ran, enter.defaultPrevented], [["send session"], false]);
	});
});

describe("two steps", () => {
	it("holds a first step a two-step key of a command on the walk starts with, shows the hint, and completes it", async () => {
		await opened("session", true);
		const first = await press('[data-composer="session"]', { key: "j", code: "KeyJ", metaKey: true });
		assert.ok(first.defaultPrevented, "the first step is consumed");
		assert.deepEqual(seen.ran, [], "the one-step key of the same press doesn't run");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-key-pending]")?.textContent,
				"⌘J was pressed, waiting for the next key",
			),
		);
		await press('[data-composer="session"]', { key: "s", code: "KeyS", metaKey: true });
		assert.deepEqual(seen.ran, ["save-all session"]);
		await waitFor(() => assert.ok(document.querySelector("[data-key-pending]") === null, "the hint gone"));
	});

	it("cancels the first step on Escape (consumed), and on a click", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "j", code: "KeyJ", metaKey: true });
		const escaped = await press('[data-composer="session"]', { key: "Escape", code: "Escape" });
		assert.equal(escaped.defaultPrevented, true);
		await press('[data-composer="session"]', { key: "j", code: "KeyJ", metaKey: true });
		await page.user.click(document.querySelector('[data-composer="session"]')!);
		await press('[data-composer="session"]', { key: "s", code: "KeyS", metaKey: true });
		assert.deepEqual(seen.ran, []);
		assert.deepEqual(
			// The modifiers' own presses are left alone.
			seen.decisions
				.map((decision) => decision.kind)
				.filter((kind) => kind !== "left"),
			["pending", "cancelled", "pending", "went-on"],
		);
	});

	it("runs the one-step key where no command on the walk has a two-step key starting there", async () => {
		await opened("notes", true);
		await press("[data-note-row]", { key: "j", code: "KeyJ", metaKey: true });
		assert.deepEqual(seen.ran, ["jump"]);
	});

	it("never lets a two-step key whose args are refused hold back the one-step key on its first step", async () => {
		await opened("notes", true);
		await press("[data-note-row]", { key: "j", code: "KeyJ", metaKey: true });
		assert.deepEqual(seen.ran, ["jump"], "the one-step key runs past the refused two-step one");
		const decision = decided();
		assert.deepEqual(decision.kind === "run" && decision.press.refused.map(({ key }) => key), ["mod+j mod+o"]);
	});

	it("ends the first step on a focus change: to another element, and to the body", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "j", code: "KeyJ", metaKey: true });
		document.querySelector<HTMLElement>('[data-button="session"]')!.focus();
		await press('[data-button="session"]', { key: "s", code: "KeyS", metaKey: true });
		await press('[data-button="session"]', { key: "j", code: "KeyJ", metaKey: true });
		document.querySelector<HTMLElement>('[data-button="session"]')!.blur();
		await waitFor(() =>
			assert.ok(document.querySelector("[data-key-pending]") === null, "the hint gone after the blur"),
		);
		await press(null, { key: "s", code: "KeyS", metaKey: true });
		assert.deepEqual(seen.ran, [], "a focus change ends the first step, also one to the body");
	});

	it("keeps a first step across bindings read with other rules (the keys editor's render between two steps)", async () => {
		await opened("session", true);
		await press('[data-button="session"]', { key: "j", code: "KeyJ", metaKey: true });
		bindingsOf(probed.commands, { admin: new Map(), pi: new Map(), person: new Map() }, true);
		await press('[data-button="session"]', { key: "s", code: "KeyS", metaKey: true });
		assert.deepEqual(seen.ran, ["save-all session"], "the chord completes");
	});

	it("ends the first step when the key rules change", async () => {
		await opened("session", true);
		await press('[data-button="session"]', { key: "j", code: "KeyJ", metaKey: true });
		await waitFor(() => assert.ok(document.querySelector("[data-key-pending]") !== null, "the hint shown"));
		seen.setRules?.({ admin: new Map(), pi: new Map(), person: new Map() });
		await waitFor(() => assert.ok(document.querySelector("[data-key-pending]") === null, "the hint gone"));
		await press('[data-button="session"]', { key: "s", code: "KeyS", metaKey: true });
		assert.deepEqual(seen.ran, [], "the first step ended with the rules it came from");
	});

	it("takes a plain second step completing a two-step key in a text field; one completing nothing is the field's", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "j", code: "KeyJ", metaKey: true });
		const completing = await press('[data-composer="session"]', { key: "e", code: "KeyE" });
		assert.deepEqual(
			[seen.ran, completing.defaultPrevented],
			[["save-all session"], true],
			"the second step is taken",
		);
		await press('[data-composer="session"]', { key: "j", code: "KeyJ", metaKey: true });
		const typed = await press('[data-composer="session"]', { key: "x", code: "KeyX" });
		assert.deepEqual([seen.ran, typed.defaultPrevented], [["save-all session"], false], "the field gets the typed x");
		const again = await press('[data-composer="session"]', { key: "e", code: "KeyE" });
		assert.equal(again.defaultPrevented, false, "the step ended: typing goes on");
	});

	it("takes a plain second step in a terminal: Ctrl+; then → runs, Ctrl+; then x types", async () => {
		await opened("session", false);
		await press('[data-terminal="session"]', { key: ";", code: "Semicolon", ctrlKey: true });
		await press('[data-terminal="session"]', { key: "ArrowRight", code: "ArrowRight" });
		assert.deepEqual(
			[seen.ran, seen.typed],
			[["pane-right"], []],
			"the terminal leaves the second step to the command",
		);
		await press('[data-terminal="session"]', { key: ";", code: "Semicolon", ctrlKey: true });
		await press('[data-terminal="session"]', { key: "x", code: "KeyX" });
		assert.deepEqual([seen.ran, seen.typed], [["pane-right"], ["session:x"]], "a key completing nothing is typed");
	});

	it("cancels the first step on Escape, also where a two-step key ends in Escape", async () => {
		await opened("session", true);
		await press('[data-button="session"]', { key: "j", code: "KeyJ", metaKey: true });
		const escaped = await press('[data-button="session"]', { key: "Escape", code: "Escape" });
		assert.deepEqual(
			[seen.ran, escaped.defaultPrevented, decided().kind],
			[[], true, "cancelled"],
			"Escape cancels the first step before any key ending in it",
		);
	});
});

describe("repeats", () => {
	it("runs a held key again for a command that repeats; consumes and doesn't run another's repeats", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "=", code: "Equal", metaKey: true }, 2);
		const repeated = await press('[data-composer="session"]', { ...T, metaKey: true }, 2);
		assert.deepEqual(seen.ran, ["bigger", "bigger", "new-terminal session"]);
		assert.equal(repeated.defaultPrevented, true);
	});
});

describe("args", () => {
	it("hands a key's args to the handler; skips a key whose args the command's schema refuses, and logs why", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "1", code: "Digit1", metaKey: true });
		const refused = await press('[data-composer="session"]', { key: "2", code: "Digit2", metaKey: true });
		assert.deepEqual([seen.ran, refused.defaultPrevented], [["open-session s1"], false]);
		const decision = decided();
		assert.equal(decision.kind === "went-on" && decision.why, "args");
		assert.equal(decision.kind === "went-on" && decision.press.refused[0]?.key, "mod+2");
	});
});

describe("a page answered", () => {
	it("hands a handler's page to the command menu", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "m", code: "KeyM", metaKey: true });
		assert.deepEqual(seen.pages, ["move page"]);
	});

	it("tells the command menu a command whose promise answered a page action's failed result", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "i", code: "KeyI", metaKey: true });
		await waitFor(() =>
			assert.deepEqual(seen.failures, ["roam-test-commands-probe.refuse: Not allowed here"], "the failure shown"),
		);
	});

	it("tells the command menu a command whose promise rejected, and reports it", async () => {
		const shown = await opened("session", true, false, "a command fails on purpose");
		await press('[data-composer="session"]', { key: "u", code: "KeyU", metaKey: true });
		await waitFor(() =>
			assert.deepEqual(seen.failures, ["roam-test-commands-probe.fail: it broke"], "the failure shown"),
		);
		const errors = shown.errors.map((error) => JSON.stringify(error));
		assert.ok(errors.length === 1 && errors[0]?.includes("roam-test-commands-probe.fail"), "reported once");
	});

	it("catches a handler's synchronous throw at the one invocation boundary: reported, told to the menu", async () => {
		const shown = await opened("session", true, false, "a command throws on purpose");
		const event = await press('[data-composer="session"]', { key: "y", code: "KeyY", metaKey: true });
		assert.deepEqual(seen.failures, ["roam-test-commands-probe.throw: thrown at once"], "the throw told to the menu");
		assert.equal(event.defaultPrevented, true);
		const errors = shown.errors.map((error) => JSON.stringify(error));
		assert.ok(errors.length === 1 && errors[0]?.includes("roam-test-commands-probe.throw"), "reported once");
	});

	it("takes only an object holding a page as a page: a handler's arrow answering another value is ignored", async () => {
		await opened("session", true);
		await press('[data-composer="session"]', { key: "b", code: "KeyB", metaKey: true });
		assert.deepEqual([seen.ran, seen.pages], [["remember"], []], "a value that is no page opens no menu");
	});
});
