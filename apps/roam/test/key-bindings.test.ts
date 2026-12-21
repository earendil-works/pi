// Which keys run which command (`src/api/v1/web/key-bindings.ts`): four layers per command (the plugin's defaults, the
// device policy's change, the Pi's, the person's: each less its `remove`, plus its `add`), the person's added keys
// first, then the Pi's, then the device policy's, then the defaults; the index by first step in that order, each layer
// in plugin order; a change naming a command no plugin declares kept and ignored; a change holding a key that doesn't
// parse skipped whole and listed; a default marked for a Mac or for other devices counted only there; the index built once per change of the declarations or the rules (and per kind of
// device), kept only while the declarations live, a command's list kept across a rebuild that didn't change it; the
// declarations' value reports a second declaration of an id and a default key that doesn't parse; and a command taking
// args has their schema, a handler may answer any promise.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { obj, plugin, type RegistryTable, str } from "@earendil-works/pi-roam/v1";
import type { Command, CommandResult } from "@earendil-works/pi-roam/v1/web";
import { bindingsOf, type KeyChange, type KeyRulesValue } from "@earendil-works/pi-roam/v1/web/kit";
import { composeCommands } from "../src/api/v1/web/commands.ts";
import { stepIndexKey } from "../src/api/v1/web/key-events.ts";
import { collected } from "./until.ts";

/** A title no test reads. */
const TITLE = plugin("roam-test")
	.messages({ en: { title: "A command" } })
	.message("title");

const NewTerminal: Command = { id: "pi.terminals.new-terminal", title: TITLE, keys: ["mod+shift+t"] };
const Clear: Command = { id: "pi.terminals.clear", title: TITLE };
const Send: Command = { id: "pi.transcript.send", title: TITLE, keys: ["enter"] };
const Open: Command = {
	id: "pi.commands.open",
	title: TITLE,
	keys: ["mod+k", { key: "mod+shift+k", platform: "other" }, { key: "mod+;", args: 1, platform: "mac" }],
};

/** The declarations' value of plugins contributing `byPlugin` (in plugin order), with what compose reported. */
function declared(byPlugin: readonly (readonly Command[])[]) {
	const reports: string[] = [];
	const table = byPlugin.map((value, at) => ({ value, plugin: `plugin-${at}`, type: undefined }));
	// A test's table: the fields compose reads.
	const value = composeCommands(table as unknown as RegistryTable<readonly Command<unknown>[]>, ({ message }) =>
		reports.push(message),
	);
	return { value, reports };
}

/** Rules of the Pi's file, the person's preference and the device policy's file. */
function rules(
	pi: Record<string, KeyChange>,
	person: Record<string, KeyChange>,
	admin: Record<string, KeyChange> = {},
): KeyRulesValue {
	return {
		admin: new Map(Object.entries(admin)),
		pi: new Map(Object.entries(pi)),
		person: new Map(Object.entries(person)),
	};
}

/** Anna's changes (the brief's trace). */
const ANNA = rules(
	{},
	{
		"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
		"pi.terminals.clear": { add: ["mod+k"] },
		"pi.transcript.send": { add: ["mod+enter"], remove: ["enter"] },
	},
);

/** Bindings built for declarations nothing else holds, both held weakly. */
function builtWeakly(): readonly WeakRef<object>[] {
	const { value } = declared([[NewTerminal, Send]]);
	return [new WeakRef(value), new WeakRef(bindingsOf(value, ANNA, true))];
}

/** The texts of `command`'s keys in effect. */
function keysOf(bindings: ReturnType<typeof bindingsOf>, command: Command): readonly string[] {
	return (bindings.byCommand.get(command.id) ?? []).map((key) => `${key.layer}:${key.text}`);
}

describe("layers", () => {
	it("applies the Pi's change to the defaults and the person's after it, the person's added first", () => {
		const { value } = declared([[NewTerminal, Send]]);
		const both = rules(
			{ "pi.terminals.new-terminal": { add: ["mod+alt+t"] }, "pi.transcript.send": { add: ["alt+enter"] } },
			{
				"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
				"pi.transcript.send": { remove: ["alt+enter"] },
			},
		);
		const bindings = bindingsOf(value, both, true);
		assert.deepEqual(keysOf(bindings, NewTerminal), ["person:mod+t", "pi:mod+alt+t"]);
		assert.deepEqual(keysOf(bindings, Send), ["default:enter"], "the person removed the Pi's key");
	});

	it("applies the device policy's change below the Pi's: the Pi's add undoes its removal, the person removes its key", () => {
		const { value } = declared([[NewTerminal, Send, Open]]);
		const layered = rules(
			{ "pi.terminals.new-terminal": { add: ["mod+shift+t"] }, "pi.commands.open": { add: ["mod+enter"] } },
			{ "pi.commands.open": { remove: ["mod+o"] } },
			{
				"pi.terminals.new-terminal": { remove: ["mod+shift+t"] },
				"pi.transcript.send": { add: ["mod+enter"] },
				"pi.commands.open": { add: ["mod+o"] },
			},
		);
		const bindings = bindingsOf(value, layered, true);
		assert.deepEqual(keysOf(bindings, NewTerminal), ["pi:mod+shift+t"], "the Pi's add undoes the policy's removal");
		assert.deepEqual(
			keysOf(bindings, Send),
			["admin:mod+enter", "default:enter"],
			"the policy's add applies below the Pi's",
		);
		assert.deepEqual(
			keysOf(bindings, Open),
			["pi:mod+enter", "default:mod+k", "default:mod+;"],
			"the person removes the policy's key",
		);
		const onEnter = bindings.byFirstStep.get(stepIndexKey({ ...NO_MODIFIERS, mod: true, key: ENTER }, true)) ?? [];
		assert.deepEqual(
			onEnter.map(({ bound }) => bound.layer),
			["pi", "admin"],
			"the Pi's keys before the device policy's in the index",
		);
	});

	it("has the defaults alone without rules, each for its kind of device, and keeps a key's args", () => {
		const commands = declared([[Open]]).value;
		assert.deepEqual(keysOf(bindingsOf(commands, undefined, false), Open), ["default:mod+k", "default:mod+shift+k"]);
		const apple = bindingsOf(commands, undefined, true);
		assert.deepEqual(keysOf(apple, Open), ["default:mod+k", "default:mod+;"]);
		assert.deepEqual(
			apple.byCommand.get(Open.id)?.map((key) => key.args),
			[undefined, 1],
		);
	});

	it("keeps a change naming a command no plugin declares, and ignores it", () => {
		const unknown = rules({}, { "acme.tools.run": { add: ["mod+r"] } });
		const bindings = bindingsOf(declared([[Send]]).value, unknown, true);
		assert.deepEqual([...bindings.byCommand.keys()], [Send.id]);
		assert.deepEqual(bindings.problems, []);
	});

	it("skips a change holding a key that doesn't parse, whole, and lists it", () => {
		const bad = rules({}, { "pi.transcript.send": { add: ["mod+enter", "mod+nokey"], remove: ["enter"] } });
		const bindings = bindingsOf(declared([[Send]]).value, bad, true);
		assert.deepEqual(keysOf(bindings, Send), ["default:enter"]);
		assert.equal(bindings.problems.length, 1);
		assert.equal(bindings.problems[0]?.command, Send.id);
	});
});

/** A step's modifiers, none held, and two keys by name: the index's keys in a case. */
const NO_MODIFIERS = { mod: false, ctrl: false, alt: false, shift: false, super: false } as const;
const K = { kind: "name", name: "k" } as const;
const T = { kind: "name", name: "t" } as const;
const ENTER = { kind: "name", name: "enter" } as const;

describe("the index", () => {
	it("lists a key's commands by layer, then plugin order: the person's Clear before the default Open on mod+k", () => {
		const { value } = declared([[Open], [NewTerminal, Clear]]);
		const bindings = bindingsOf(value, ANNA, true);
		const onK = bindings.byFirstStep.get(stepIndexKey({ ...NO_MODIFIERS, mod: true, key: K }, true)) ?? [];
		assert.deepEqual(
			onK.map(({ bound }) => `${bound.layer}:${bound.command}`),
			["person:pi.terminals.clear", "default:pi.commands.open"],
		);
		assert.equal(
			bindings.byFirstStep.get(stepIndexKey({ ...NO_MODIFIERS, mod: true, shift: true, key: T }, true)),
			undefined,
		);
	});

	it("is built once per change of the declarations or the rules, and per kind of device", () => {
		const { value } = declared([[NewTerminal, Send, Clear]]);
		const first = bindingsOf(value, ANNA, true);
		assert.ok(bindingsOf(value, ANNA, true) === first, "the same bindings for the same inputs");
		assert.ok(bindingsOf(value, ANNA, false) !== first, "another kind of device builds anew");
		const other = rules({}, { "pi.transcript.send": { add: ["mod+enter"], remove: ["enter"] } });
		const next = bindingsOf(value, other, true);
		assert.ok(next !== first, "a change of the rules builds anew");
		assert.ok(bindingsOf(value, other, true) === next, "built once for the new rules");
	});

	it("keeps the bindings of each rules value: two readers of different rules alternating rebuild nothing", () => {
		const { value } = declared([[NewTerminal, Send, Clear]]);
		const other = rules({}, { "pi.transcript.send": { add: ["mod+enter"] } });
		const mine = bindingsOf(value, ANNA, true);
		const theirs = bindingsOf(value, other, true);
		const none = bindingsOf(value, undefined, true);
		assert.ok(bindingsOf(value, ANNA, true) === mine, "the first reader's kept");
		assert.ok(bindingsOf(value, other, true) === theirs, "the second reader's kept");
		assert.ok(bindingsOf(value, undefined, true) === none, "no rules: their own slot");
	});

	it("keeps the bindings built only while their declarations live", async () => {
		const refs = builtWeakly();
		assert.ok(await collected(refs), "the declarations and their bindings are collected");
	});

	it("keeps a command's list across a rebuild that didn't change it", () => {
		const { value } = declared([[NewTerminal, Send]]);
		const before = bindingsOf(value, ANNA, true);
		const after = bindingsOf(
			value,
			rules({}, { "pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] } }),
			true,
		);
		assert.ok(after !== before);
		assert.ok(after.byCommand.get(NewTerminal.id) === before.byCommand.get(NewTerminal.id), "New terminal unchanged");
		assert.ok(after.byCommand.get(Send.id) !== before.byCommand.get(Send.id), "Send changed");
	});
});

describe("the types of a command", () => {
	it("asks a command taking args for their schema, and takes any promise as a handler's answer", () => {
		const withSchema: Command<{ readonly session: string }> = {
			id: "acme.open",
			title: TITLE,
			args: obj({ session: str() }),
		};
		// @ts-expect-error a command taking args has their schema
		const withoutSchema: Command<{ readonly session: string }> = { id: "acme.open", title: TITLE };
		// A handler answering `useAction`'s `run` (a promise of its result), as the docs show.
		const answer: CommandResult = Promise.resolve({ kind: "done" as const });
		assert.deepEqual([withSchema.id, withoutSchema.id, answer instanceof Promise], ["acme.open", "acme.open", true]);
	});
});

describe("declarations", () => {
	it("keeps the first of an id in plugin order and reports the second, and a default key that doesn't parse", () => {
		const twin: Command = { id: Send.id, title: TITLE, keys: ["mod+s"] };
		const broken: Command = { id: "acme.broken", title: TITLE, keys: ["mod+nokey", "mod+b"] };
		const { value, reports } = declared([[Send], [twin, broken]]);
		assert.ok(value.get(Send.id)?.value === Send, "the first declaration kept");
		assert.equal(reports.length, 2);
		assert.deepEqual(keysOf(bindingsOf(value, undefined, true), broken), ["default:mod+b"]);
	});
});
