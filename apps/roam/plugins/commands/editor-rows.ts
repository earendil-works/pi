// The keys editor's rows (target §21, "Commands and keys"): one per declared command, with or without keys, from the
// keys in effect on this device (`bindingsOf`: the plugin's defaults, the Pi's file, the person's entry) and the
// person's entries. A row holds its title, its plugin's title, the args a new key of it may hand (`KeyArgs`, from the
// command's schema and its defaults' args), its keys in effect each with its layer (Default, "From this Pi", yours),
// its args in words and the other commands a key is also on (the same press, or a two-step key whose first step it is: a
// press reads them together), the keys the person removed (to restore), whether the person has an entry (Reset), and
// the problems of the Pi's or the person's change for it. After the declared ones, a row per entry of the person's
// naming a command no plugin declares (kept, ignored: Reset deletes it). Searched by title, or by a key; shown in groups,
// one per plugin by its title, the entries no plugin declares last (`editorGroups`). Keys are
// compared as this device presses them (`stepIndexKey`: off a Mac `ctrl+t` and `mod+t` are one press, on a Mac `super`
// and `mod`), never by their text, which stays as written for storage.

import { checkValue, type JsonValue, type KeySteps, matchesWords, type Schema } from "@earendil-works/pi-roam/v1";
import type { Command } from "@earendil-works/pi-roam/v1/web";
import {
	type Bindings,
	type BoundKey,
	type DeclaredCommands,
	type KeyProblem,
	stepIndexKey,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type KeyEntries, sameJson } from "./key-entries.ts";

/** One key of a row: in effect, as this device presses it, its args in words (none without), the commands it is also on. */
export type RowKey = {
	readonly bound: BoundKey;
	readonly press: string;
	readonly args: string | undefined;
	readonly also: readonly string[];
};

/**
 * What a new key of a command hands its handler: nothing (no schema); one of the values its defaults hand (`choice`,
 * Go to tab's 1 to 9); or a value typed as JSON, checked by the schema (`typed`). `optional`: the schema takes none too.
 */
export type KeyArgs =
	| { readonly kind: "none" }
	| { readonly kind: "choice"; readonly values: readonly JsonValue[]; readonly optional: boolean }
	| { readonly kind: "typed"; readonly schema: Schema<unknown>; readonly optional: boolean };

/** One row: a declared command, or a person's entry naming a command no plugin declares. */
export type EditorRow =
	| {
			readonly kind: "declared";
			readonly command: string;
			readonly title: string;
			/** Its plugin's title, and its plugin's name: what its group is by, the same while the title loads. */
			readonly plugin: string;
			readonly owner: string;
			readonly args: KeyArgs;
			readonly keys: readonly RowKey[];
			/** The keys the person removed (in `remove`), as written. */
			readonly removed: readonly string[];
			readonly changed: boolean;
			readonly problems: readonly KeyProblem[];
	  }
	| { readonly kind: "unknown"; readonly command: string };

/** How a row's titles read: the command's, its plugin's; and its plugin's name. */
export type RowTitles = {
	readonly command: (command: string) => string;
	readonly plugin: (command: string) => string;
	readonly owner: (command: string) => string;
};

/** `steps` as this device (`apple`) presses them: each step's index key, one space between. */
export function pressOf(steps: KeySteps, apple: boolean): string {
	return steps.map((step) => stepIndexKey(step, apple)).join(" ");
}

/**
 * Every declared command's row, by title (then by its plugin's), and after them the person's entries for commands no
 * plugin declares.
 */
export function editorRows(
	commands: DeclaredCommands,
	bindings: Bindings,
	entries: KeyEntries,
	titles: RowTitles,
): readonly EditorRow[] {
	const presses = keysByPress(bindings);
	const problems = new Map<string, KeyProblem[]>();
	for (const problem of bindings.problems) {
		const list = problems.get(problem.command);
		if (list === undefined) problems.set(problem.command, [problem]);
		else list.push(problem);
	}
	const rows: EditorRow[] = [];
	for (const [command, declared] of commands) {
		const keys = (bindings.byCommand.get(command) ?? []).map((bound) => {
			const press = pressOf(bound.steps, bindings.apple);
			// A key's args are JSON, as the format's.
			const args = bound.args === undefined ? undefined : argsText(bound.args as JsonValue);
			return { bound, press, args, also: alsoOn(presses, bound, press, command, bindings.apple) };
		});
		rows.push({
			kind: "declared",
			command,
			title: titles.command(command),
			plugin: titles.plugin(command),
			owner: titles.owner(command),
			args: keyArgs(declared.value),
			keys,
			removed: entries[command]?.remove ?? NONE,
			changed: Object.hasOwn(entries, command),
			problems: problems.get(command) ?? NONE_PROBLEMS,
		});
	}
	rows.sort((a, b) => order(a).localeCompare(order(b)));
	for (const command of Object.keys(entries).sort())
		if (!commands.has(command)) rows.push({ kind: "unknown", command });
	return rows;
}

const NONE: readonly string[] = [];

/** A command's args for a new key (see `KeyArgs`). */
function keyArgs(command: Command<unknown>): KeyArgs {
	const schema = command.args;
	if (schema === undefined) return NO_ARGS;
	const optional = checkValue(schema, undefined) === undefined;
	const values: JsonValue[] = [];
	for (const binding of command.keys ?? []) {
		// A declaration's args are JSON, as every key's (the format's).
		const args = typeof binding === "string" ? undefined : (binding.args as JsonValue | undefined);
		if (args !== undefined && !values.some((value) => sameJson(value, args))) values.push(args);
	}
	return values.length === 0 ? { kind: "typed", schema, optional } : { kind: "choice", values, optional };
}

const NO_ARGS: KeyArgs = { kind: "none" };

/** `args` in words: a number, text or flag as it is, anything else as compact JSON. */
export function argsText(args: JsonValue): string {
	return typeof args === "object" && args !== null ? JSON.stringify(args) : String(args);
}
const NONE_PROBLEMS: readonly KeyProblem[] = [];

/**
 * A group of rows under its heading: a plugin's commands, or the entries no plugin declares. `key` is the plugin's name
 * (the same while its title loads), `""` for the entries no plugin declares.
 */
export type EditorGroup = { readonly key: string; readonly heading: string; readonly rows: readonly EditorRow[] };

/**
 * `rows` (in their order) by plugin, the groups by the plugins' titles; the entries naming a command no plugin declares
 * last, under `unknownHeading`.
 */
export function editorGroups(rows: readonly EditorRow[], unknownHeading: string): readonly EditorGroup[] {
	const byPlugin = new Map<string, { heading: string; rows: EditorRow[] }>();
	const unknown: EditorRow[] = [];
	for (const row of rows) {
		if (row.kind === "unknown") {
			unknown.push(row);
			continue;
		}
		const listed = byPlugin.get(row.owner);
		if (listed === undefined) byPlugin.set(row.owner, { heading: row.plugin, rows: [row] });
		else listed.rows.push(row);
	}
	const groups = [...byPlugin]
		.map(([key, { heading, rows: listed }]) => ({ key, heading, rows: listed }))
		.sort((a, b) => a.heading.localeCompare(b.heading));
	return unknown.length === 0 ? groups : [...groups, { key: "", heading: unknownHeading, rows: unknown }];
}

function order(row: EditorRow): string {
	return row.kind === "declared" ? `${row.title}\u0000${row.plugin}` : row.command;
}

/** Every key in effect by its press, and by its first step's press, with the commands it is on. */
type KeysByPress = {
	readonly whole: ReadonlyMap<string, readonly string[]>;
	readonly first: ReadonlyMap<string, readonly string[]>;
};

function keysByPress(bindings: Bindings): KeysByPress {
	const whole = new Map<string, string[]>();
	const first = new Map<string, string[]>();
	for (const [command, keys] of bindings.byCommand)
		for (const key of keys) {
			add(whole, pressOf(key.steps, bindings.apple), command);
			add(first, stepIndexKey(key.steps[0], bindings.apple), command);
		}
	return { whole, first };
}

function add(map: Map<string, string[]>, press: string, command: string): void {
	const list = map.get(press);
	if (list === undefined) map.set(press, [command]);
	else if (!list.includes(command)) list.push(command);
}

/**
 * The other commands on `bound`'s press: the same press, a two-step key starting with it (for one step), or its first
 * step alone (for two): a press reads them together.
 */
function alsoOn(
	presses: KeysByPress,
	bound: BoundKey,
	press: string,
	command: string,
	apple: boolean,
): readonly string[] {
	const near =
		bound.steps.length === 1
			? [...(presses.whole.get(press) ?? []), ...(presses.first.get(press) ?? [])]
			: [...(presses.whole.get(press) ?? []), ...(presses.whole.get(stepIndexKey(bound.steps[0], apple)) ?? [])];
	return [...new Set(near)].filter((other) => other !== command);
}

/** Whether presses `a` and `b` meet: the same, or one the first step of the other. */
function samePressOrFirst(a: string, b: string): boolean {
	return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);
}

/** Whether `row` shows under the query: its title or its plugin's has the words; for a key, one of its keys meets it. */
export function rowMatches(row: EditorRow, search: EditorSearch): boolean {
	switch (search.kind) {
		case "all":
			return true;
		case "text":
			return row.kind === "declared"
				? matchesWords(`${row.title} ${row.plugin}`, search.text)
				: matchesWords(row.command, search.text);
		case "press":
			return row.kind === "declared" && row.keys.some(({ press }) => samePressOrFirst(press, search.press));
		case "command":
			return row.command === search.command;
	}
}

/**
 * What the list shows: everything, rows matching words, rows with a key meeting a press (`pressOf`), or one command (the
 * menu's Change keys…).
 */
export type EditorSearch =
	| { readonly kind: "all" }
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "press"; readonly press: string }
	| { readonly kind: "command"; readonly command: string };
