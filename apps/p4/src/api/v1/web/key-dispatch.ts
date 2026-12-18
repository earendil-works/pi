// The page's one key dispatcher (target §21, "Commands and keys"): a `keydown` listener on the window in the bubbling
// phase, which the base's page facet starts. Per press: leave it alone (an element handled it, an input method, a
// modifier alone, the focus in a frame, a plain key in a text field but right after a first step: typing stops here, a
// few reads and no allocation; Escape on a pending first step cancels it); name it; find the keys bound to it
// (`key-bindings.ts`'s index, one lookup by name and one by place; none bound: a decision made once); find where to
// start and walk outwards (`scope-walk.ts`), where at each scope the first bound command it has a handler for runs,
// unless a two-step key of a command handled on the walk starts with this press (then it is a pending first step,
// consumed, with a hint, until the next press completes it, or Escape, a focus change, a click or a change of the
// bindings ends it). A first press that types a control character (`isControlKey`: Ctrl+C, Ctrl+R) inside a scope that
// keeps them (a terminal) is the content's: only the handlers in that scope and inside it are asked; every other key,
// and the second step of a key already started, walks on as anywhere. A key's args are checked against the command's
// schema, a key whose args fail skipped (a two-step one's at its first step). A held key's repeats run only a command
// that `repeats`; the others' are consumed and run nothing (decided: the first press took the key, so its repeats are
// the command's, never the browser's). A handler's promise is watched, not awaited: a rejection or a page action's
// failed `Result` goes to the command menu to show (`CommandMenu`'s `failed`); its `{ page }` answer goes there to
// open. Each decision goes to the key log (`KeyLog`) as it is made, the press's details (`KeyPress`) built only while
// one is contributed. `decide` is pure over the press and the page's state, so `useCommandTakes` asks it what the
// dispatcher would do. Browser only.

import { checkValue, reportError } from "../index.ts";
import { stepText } from "../shared/key-names.ts";
import type { CommandMenuValue, CommandResult, DeclaredCommands, KeyLogValue, KeyRulesValue } from "./commands.ts";
import { type Bindings, type BoundKey, bindingsOf, type IndexedKey } from "./key-bindings.ts";
import {
	appleDevice,
	isModifierKey,
	keyLabel,
	type Pressed,
	pressedIndexKeys,
	pressedOf,
	pressedStep,
	stepMatches,
} from "./key-events.ts";
import { type Pending, type PendingKeys, pendingOf } from "./pending-key.ts";
import {
	type Handler,
	handlerIn,
	nextScope,
	type PageScopes,
	type Scope,
	scopesOf,
	skipped,
	startScope,
} from "./scope-walk.ts";

/** What the dispatcher decided for one press (the key log's line). */
export type KeyDecision =
	/** Left alone at the first step: the key goes on to the element and the browser. */
	| { readonly kind: "left"; readonly why: "element" | "input-method" | "modifier" | "frame" | "field" }
	/** Read and walked, and nobody took it: the key goes on. */
	| { readonly kind: "went-on"; readonly why: "unbound" | "nobody" | "kept" | "args"; readonly press: KeyPress }
	/** A handler runs: `scope`'s, for `bound`'s command. */
	| {
			readonly kind: "run";
			readonly press: KeyPress;
			readonly bound: BoundKey;
			readonly scope: Scope;
			readonly handler: Handler;
	  }
	/** The first step of a two-step key: consumed, waiting for the next press. */
	| { readonly kind: "pending"; readonly press: KeyPress; readonly pending: Pending }
	/** A held key's repeat of a command that doesn't repeat: consumed, nothing runs. */
	| { readonly kind: "repeat-ignored"; readonly press: KeyPress; readonly command: string }
	/** Escape on a pending first step: consumed, the step cancelled. */
	| { readonly kind: "cancelled" };

/**
 * A press as the dispatcher read it, while a key log follows (else one empty press for all): its key as written here,
 * the commands bound, the scopes walked, args refused.
 */
export type KeyPress = {
	readonly key: string;
	readonly bound: readonly string[];
	readonly walked: readonly string[];
	readonly refused: readonly Refusal[];
};

/** A key skipped because its command's schema refused its args. */
export type Refusal = { readonly command: string; readonly key: string; readonly reason: string };

/** What a decision reads besides the press: the page's registries and scopes, the pending step, the device. */
export type KeysInput = {
	readonly commands: DeclaredCommands | undefined;
	readonly rules: KeyRulesValue | undefined;
	readonly scopes: PageScopes;
	readonly pending: Pending | undefined;
	readonly apple: boolean;
	readonly focused: Element | null;
	/** Whether a key log follows: the press's details (`KeyPress`) are built only then. */
	readonly traced: boolean;
};

/** What the dispatcher reads at each press: the registries' values now. */
export type KeysReader = {
	readonly commands: () => DeclaredCommands | undefined;
	readonly rules: () => KeyRulesValue | undefined;
	readonly menu: () => CommandMenuValue | undefined;
	readonly log: () => KeyLogValue | undefined;
};

/**
 * For the base's page facet only: dispatches `window`'s key presses (see the file's head) for its life, reading the
 * registries through `read` at each press. Answers its stop.
 */
export function dispatchKeys(window: Window, read: KeysReader): () => void {
	const scopes = scopesOf(window);
	const pendingKeys = pendingOf(window);
	const pressed = (event: KeyboardEvent) => {
		const focused = window.document.activeElement;
		const log = read.log();
		// Typing stops here: the first step's reads, no allocation.
		const decision =
			leftAlone(event, pendingKeys.pending, focused) ??
			readPress(event, {
				commands: read.commands(),
				rules: read.rules(),
				scopes,
				pending: pendingKeys.pending,
				apple: appleDevice(),
				focused,
				traced: log !== undefined,
			});
		log?.(event, decision);
		act(event, decision, pendingKeys, read);
	};
	// A focus change (also to the body: `focusout` alone) or a click ends a pending step.
	const cancel = () => pendingKeys.set(undefined);
	window.addEventListener("keydown", pressed);
	window.addEventListener("pointerdown", cancel, true);
	window.addEventListener("focusin", cancel, true);
	window.addEventListener("focusout", cancel, true);
	return () => {
		window.removeEventListener("keydown", pressed);
		window.removeEventListener("pointerdown", cancel, true);
		window.removeEventListener("focusin", cancel, true);
		window.removeEventListener("focusout", cancel, true);
		pendingKeys.set(undefined);
	};
}

/** Carries `decision` out: consumes the press it takes, keeps or ends the pending step, runs the handler. */
function act(event: KeyboardEvent, decision: KeyDecision, pendingKeys: PendingKeys, read: KeysReader): void {
	switch (decision.kind) {
		case "left":
			if (decision.why !== "modifier") pendingKeys.set(undefined);
			return;
		case "went-on":
			pendingKeys.set(undefined);
			return;
		case "pending":
			event.preventDefault();
			pendingKeys.set(decision.pending);
			return;
		case "repeat-ignored":
		case "cancelled":
			event.preventDefault();
			pendingKeys.set(undefined);
			return;
		case "run":
			event.preventDefault();
			pendingKeys.set(undefined);
			runCommand(decision.bound.command, () => decision.handler.run(decision.bound.args), read.menu());
			return;
	}
}

/**
 * Runs a handler of `command` (`run`), as the dispatcher does and the command menu's picks do: the one invocation
 * boundary. A synchronous throw is caught, reported and told to the command menu (`failed`), as a rejection is; what
 * it answered is taken as `takeResult` takes it.
 */
export function runCommand(command: string, run: () => CommandResult, menu: CommandMenuValue | undefined): void {
	let result: CommandResult;
	try {
		result = run();
	} catch (error) {
		reportError(`pi-roam: the command "${command}" failed`, error);
		menu?.failed(command, error);
		return;
	}
	takeResult(command, result, menu);
}

/**
 * Takes what a handler of `command` answered (`runCommand` runs it): a promise is watched, not awaited, and a failure
 * of it goes to the command menu (`failed`: a rejection, also reported, or a page action's failed `Result`); a page
 * goes to the command menu; anything else is ignored.
 */
export function takeResult(command: string, result: CommandResult, menu: CommandMenuValue | undefined): void {
	if (result instanceof Promise) {
		result.then(
			(value: unknown) => {
				const words = failedWords(value);
				if (words !== undefined) menu?.failed(command, words);
			},
			(error: unknown) => {
				reportError(`pi-roam: the command "${command}" failed`, error);
				menu?.failed(command, error);
			},
		);
		return;
	}
	// The seam TypeScript leaves open: a handler typed to return `void` may return any value (`() => slot.set(x)`
	// answers `true`), so only an object holding a `page` is a page answer; anything else is nothing.
	if (typeof result !== "object" || result === null || !("page" in result)) return;
	if (menu === undefined) {
		reportError(`pi-roam: the command "${command}" answered a page`, new Error("no command menu is installed"));
		return;
	}
	menu.open(result.page);
}

/**
 * The words of a page action's failed `Result` (`useAction`'s `run` answers one, never rejects), if `value` is one: the
 * seam TypeScript leaves open, as a handler's promise is typed `Promise<unknown>`, so it is read by its shape alone.
 */
function failedWords(value: unknown): string | undefined {
	if (typeof value !== "object" || value === null || !("kind" in value) || value.kind !== "failed") return undefined;
	return "error" in value && typeof value.error === "string" ? value.error : undefined;
}

/** What the dispatcher would do with `event` now (see the file's head): pure over the press and `input`. */
export function decide(event: KeyboardEvent, input: KeysInput): KeyDecision {
	return leftAlone(event, input.pending, input.focused) ?? readPress(event, input);
}

/** `keyCode` an input method's composing press reports where `isComposing` is false (Safari's first press). */
const INPUT_METHOD_KEY = 229;

/** The first step's decisions, each made once: a press left alone makes nothing. */
const LEFT_ELEMENT: KeyDecision = { kind: "left", why: "element" };
const LEFT_INPUT_METHOD: KeyDecision = { kind: "left", why: "input-method" };
const LEFT_MODIFIER: KeyDecision = { kind: "left", why: "modifier" };
const LEFT_FRAME: KeyDecision = { kind: "left", why: "frame" };
const LEFT_FIELD: KeyDecision = { kind: "left", why: "field" };
const CANCELLED: KeyDecision = { kind: "cancelled" };

/**
 * The first step: a press left alone (one of the constants above), Escape cancelling a pending step, or none for a
 * press to read. A plain key in a text field is the field's, but for the press right after a first step: that one is
 * read as the second step (a two-step key it completes is taken, a field's or a kept scope's alike; one completing
 * nothing goes on to the field and ends the step), so only someone who just pressed a first step has the next key taken.
 */
function leftAlone(
	event: KeyboardEvent,
	pending: Pending | undefined,
	focused: Element | null,
): KeyDecision | undefined {
	if (event.defaultPrevented) return LEFT_ELEMENT;
	if (event.isComposing || event.keyCode === INPUT_METHOD_KEY) return LEFT_INPUT_METHOD;
	if (isModifierKey(event.key)) return LEFT_MODIFIER;
	if (focused?.tagName === "IFRAME") return LEFT_FRAME;
	if (pending !== undefined && event.key === "Escape") return CANCELLED;
	if (pending === undefined && isPlainPress(event) && isTextField(focused)) return LEFT_FIELD;
	return undefined;
}

/** A function key's `event.key`. */
const FUNCTION_KEY = /^F([1-9]|1[0-2])$/;

/** Whether `event` is a plain key: no Cmd, Ctrl or Alt held (Shift alone stays plain), and no function key. */
function isPlainPress(event: KeyboardEvent): boolean {
	return !event.metaKey && !event.ctrlKey && !event.altKey && !FUNCTION_KEY.test(event.key);
}

/** The input types that take no text: a plain key on them is a key of the page's. */
const NO_TEXT_INPUTS: ReadonlySet<string> = new Set([
	"button",
	"checkbox",
	"color",
	"file",
	"image",
	"radio",
	"range",
	"reset",
	"submit",
]);

/** Editable content and text boxes, the element itself or around it. */
const TEXT_FIELD =
	'[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"]';

/**
 * Whether `element` takes text: an input that does, a text area, a select, editable content, a text box (where a plain
 * key is the field's; a handler of a key a field has its own meaning for, Select all, stands back there too).
 */
export function isTextField(element: Element | null): boolean {
	if (element === null) return false;
	switch (element.tagName) {
		case "TEXTAREA":
		case "SELECT":
			return true;
		case "INPUT":
			return !NO_TEXT_INPUTS.has(element.getAttribute("type") ?? "text");
		default:
			return element.closest(TEXT_FIELD) !== null;
	}
}

/** A press read: the second step of a pending key from the declarations and rules in effect, else a first press. */
function readPress(event: KeyboardEvent, input: KeysInput): KeyDecision {
	const pressed = pressedOf(event);
	const bindings = bindingsOf(input.commands, input.rules, input.apple);
	const { pending } = input;
	if (pending !== undefined && pending.commands === input.commands && pending.rules === input.rules)
		return secondStep(event, pressed, pending, input);
	return firstStep(event, pressed, bindings, input);
}

/** One press for every decision while no key log follows. */
const UNTRACED: KeyPress = { key: "", bound: [], walked: [], refused: [] };

/** A press bound to nothing while no key log follows: made once. */
const UNBOUND: KeyDecision = { kind: "went-on", why: "unbound", press: UNTRACED };

/** A first press: walks for its keys (see the file's head). */
function firstStep(event: KeyboardEvent, pressed: Pressed, bindings: Bindings, input: KeysInput): KeyDecision {
	const candidates = boundTo(pressed, bindings);
	if (candidates.length === 0)
		return input.traced
			? { kind: "went-on", why: "unbound", press: traced(written(pressed, input), [], undefined) }
			: UNBOUND;
	const walk = walked(candidates, "first", event, input);
	const press = input.traced ? traced(written(pressed, input), candidates, walk) : UNTRACED;
	if (walk.chords.length > 0) {
		const label = keyLabel([pressedStep(pressed, input.apple)], input.apple);
		const pending = {
			text: written(pressed, input),
			label,
			chords: walk.chords,
			commands: input.commands,
			rules: input.rules,
		};
		return { kind: "pending", press, pending };
	}
	const { found } = walk;
	if (found === undefined) return { kind: "went-on", why: missed(walk), press };
	if (event.repeat && input.commands?.get(found.bound.command)?.value.repeats !== true)
		return { kind: "repeat-ignored", press, command: found.bound.command };
	return { kind: "run", press, ...found };
}

/** No key bound to a press. */
const NOTHING_BOUND: readonly IndexedKey[] = [];

/** The keys whose first step `pressed` is, in order: one lookup by its name, one by its place. */
function boundTo(pressed: Pressed, bindings: Bindings): readonly IndexedKey[] {
	const { byName, byCode } = pressedIndexKeys(pressed);
	const named = byName === undefined ? undefined : bindings.byFirstStep.get(byName);
	const placed = bindings.byFirstStep.get(byCode);
	if (placed === undefined) return named ?? NOTHING_BOUND;
	if (named === undefined) return placed;
	return [...named, ...placed].sort((a, b) => a.order - b.order);
}

/** `pressed` written as a person writes it on this device. */
function written(pressed: Pressed, input: KeysInput): string {
	return stepText(pressedStep(pressed, input.apple));
}

/** What a walk found: the handler to run, the two-step keys its press starts, and (traced) the scopes and refusals. */
type Walk = {
	readonly found: { readonly bound: BoundKey; readonly scope: Scope; readonly handler: Handler } | undefined;
	readonly chords: readonly IndexedKey[];
	readonly kept: Scope | undefined;
	readonly refusals: number;
	readonly walked: readonly string[] | undefined;
	readonly refused: readonly Refusal[] | undefined;
};

/**
 * Walks outwards from where a press starts for `candidates`: at each scope the first one it has a handler for whose
 * args pass is found; at a first step a two-step key of a command handled on the walk is gathered instead (its args
 * checked first, so one refused never holds back a one-step key); a scope keeping the press (`keptScope`) ends the walk.
 */
function walked(
	candidates: readonly IndexedKey[],
	step: "first" | "second",
	event: KeyboardEvent,
	input: KeysInput,
): Walk {
	const start = startScope(input.scopes, input.focused);
	const kept = step === "first" ? keptScope(start, event, input) : undefined;
	const walkedNames = input.traced ? ([] as string[]) : undefined;
	const refused = input.traced ? ([] as Refusal[]) : undefined;
	const chords = new Set<IndexedKey>();
	let refusals = 0;
	let found: Walk["found"];
	for (let scope = start; scope !== undefined; scope = nextScope(scope, input.scopes)) {
		if (skipped(scope, input.scopes)) continue;
		walkedNames?.push(scope.name);
		for (const candidate of candidates) {
			const { bound } = candidate;
			const chord = step === "first" && bound.steps.length === 2;
			if (chord ? chords.has(candidate) : found !== undefined) continue;
			const handler = handlerIn(scope, bound.command);
			if (handler === undefined) continue;
			const refusal = argsRefusal(bound, input.commands);
			if (refusal !== undefined) {
				refusals += 1;
				refused?.push({ command: bound.command, key: bound.text, reason: refusal });
			} else if (chord) chords.add(candidate);
			else found = { bound, scope, handler };
		}
		if (scope === kept || (step === "second" && found !== undefined)) break;
	}
	return { found, chords: [...chords], kept, refusals, walked: walkedNames, refused };
}

/** The scope that keeps `event`: for a control key, the nearest scope from `start` out that keeps them; else none. */
function keptScope(start: Scope | undefined, event: KeyboardEvent, input: KeysInput): Scope | undefined {
	if (!isControlKey(event)) return undefined;
	for (let scope = start; scope !== undefined; scope = nextScope(scope, input.scopes)) if (scope.keeps) return scope;
	return undefined;
}

/** A letter key's place. */
const LETTER_PLACE = /^Key[A-Z]$/;

/** The places besides the letters whose key types a control character with Ctrl alone: `[`, `\`, `]`, `/`, Space. */
const CONTROL_PLACES: ReadonlySet<string> = new Set(["BracketLeft", "Backslash", "BracketRight", "Slash", "Space"]);

/** The characters that type a control character with Ctrl however they are reached: `@`, `^`, `_` (Shift+2, 6, -). */
const CONTROL_CHARACTERS: ReadonlySet<string> = new Set(["@", "^", "_"]);

/**
 * Whether `event` types a control character in a terminal: Ctrl without Cmd or Alt, on a letter or one of
 * `CONTROL_PLACES` with nothing else held, or on a key typing one of `CONTROL_CHARACTERS` (Ctrl+_ is undo in a shell's
 * line editor). Ctrl+Shift with a letter types none: terminals leave those to the app. The same on every device: a
 * Mac's terminal reads Ctrl+C as one too.
 */
function isControlKey(event: KeyboardEvent): boolean {
	if (!event.ctrlKey || event.metaKey || event.altKey) return false;
	if (CONTROL_CHARACTERS.has(event.key)) return true;
	return !event.shiftKey && (LETTER_PLACE.test(event.code) || CONTROL_PLACES.has(event.code));
}

/** Why `bound`'s args are refused by its command's schema (a command without one takes none); none: they pass. */
function argsRefusal(bound: BoundKey, commands: DeclaredCommands | undefined): string | undefined {
	const schema = commands?.get(bound.command)?.value.args;
	if (schema === undefined) return bound.args === undefined ? undefined : "the command takes no args";
	return checkValue(schema, bound.args);
}

/** Why a walk that found nothing let the key go on. */
function missed(walk: Walk): "nobody" | "kept" | "args" {
	return walk.refusals > 0 ? "args" : walk.kept !== undefined ? "kept" : "nobody";
}

/** A press's details for the key log. */
function traced(key: string, candidates: readonly IndexedKey[], walk: Walk | undefined): KeyPress {
	return {
		key,
		bound: candidates.map(({ bound }) => bound.command),
		walked: walk?.walked ?? [],
		refused: walk?.refused ?? [],
	};
}

/** The press after a pending first step: completes a two-step key handled on the walk, else nothing runs. */
function secondStep(event: KeyboardEvent, pressed: Pressed, pending: Pending, input: KeysInput): KeyDecision {
	// A held first step's repeats keep it pending.
	if (event.repeat)
		return { kind: "pending", press: input.traced ? { ...UNTRACED, key: pending.text } : UNTRACED, pending };
	const completing = pending.chords.filter(({ bound }) => {
		const second = bound.steps[1];
		return second !== undefined && stepMatches(second, pressed, input.apple);
	});
	const walk = walked(completing, "second", event, input);
	const press = input.traced ? traced(`${pending.text} ${written(pressed, input)}`, completing, walk) : UNTRACED;
	if (walk.found !== undefined) return { kind: "run", press, ...walk.found };
	return { kind: "went-on", why: completing.length === 0 ? "unbound" : missed(walk), press };
}

/** Whether the dispatcher takes a press it decided so (consumes it): what `useCommandTakes` answers. */
export function takes(decision: KeyDecision): boolean {
	return (
		decision.kind === "run" ||
		decision.kind === "pending" ||
		decision.kind === "repeat-ignored" ||
		decision.kind === "cancelled"
	);
}
