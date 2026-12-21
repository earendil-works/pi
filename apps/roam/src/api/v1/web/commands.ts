// Commands as plugins declare them on the page, and the base's registries about them (target §21, "Commands and keys"):
// a command is a named action with a title, the search terms and priority Cmd+K ranks it by, an icon, its default keys
// and the args a key may hand it; Cmd+K and the keys editor list every declared one, a key, the menu or a button runs
// it where a handler for it is mounted (`useCommand`, `command-scope.ts`). A plugin writes a command as a constant (its
// contract's, so other plugins name it too) and registers it from its web facet with `command(self, Command)`: the
// page's registry `Commands` keeps one per id, the first in plugin order, and reports a second and a default key that
// doesn't parse. Everything names a command by its id: each plugin bundles its own copy of a contract, so two copies of
// one command are two objects. Which keys run a command is its defaults, changed by the Pi's `keybindings.json` and
// then by the person's preference (`KeyRules`, the commands plugin's contribution; `key-bindings.ts` applies them). The
// commands plugin also gets the pages handlers answer (`CommandMenu`) and every press's decision while it logs them
// (`KeyLog`). Browser only.

import { defineRegistry } from "@earendil-works/chord";
import type { ComponentType, ReactNode } from "react";
import {
	type ComposeContext,
	collect,
	collectedByKey,
	type FacetSelf,
	type MessageData,
	type RegistryTable,
	type Schema,
	type TableItem,
} from "../index.ts";
import { parseKey } from "../shared/key-names.ts";
import type { KeyDecision } from "./key-dispatch.ts";

/**
 * A command: what Cmd+K and the keys editor list, and the keys it has unless a person changes them. A command whose
 * handler takes args (`A`) has their schema; a key's args are checked against it when the key is pressed.
 */
export type Command<A = undefined> = {
	/** Its name, made by its plugin's maker: `terminalsPlugin.id("new-terminal")`. */
	readonly id: string;
	/** Its title, a message of its plugin's. */
	readonly title: MessageData;
	/** Words or phrases Cmd+K also finds it by, messages of its plugin's: Switch session… by "Change session". */
	readonly searchTerms?: readonly MessageData[];
	/**
	 * Orders it in Cmd+K among the commands a query matches as well (the same score, both by title or both by search
	 * term): higher first, never above a better match. Any integer, none 0, a negative one lowering it. New session and
	 * Switch session… have 1.
	 */
	readonly priority?: number;
	/** Also offer this command for a typed query. A page it opens starts with that query in its field. */
	readonly forQuery?: {
		readonly title: (query: string) => MessageData;
		readonly placeholder: MessageData;
	};
	readonly icon?: ComponentType;
	/** Its default keys; none: it has no keys until a person adds some. */
	readonly keys?: readonly KeyBinding[];
	/** A held key runs it again (Bigger text); otherwise a held key's repeats run nothing. */
	readonly repeats?: true;
} & CommandArgs<A>;

/**
 * A command's args: a schema for args a handler takes (required), none for a command without; any command for
 * `Command<unknown>`, what takes every command (the registry, the hooks).
 */
type CommandArgs<A> = unknown extends A
	? { readonly args?: Schema<unknown> }
	: [A] extends [undefined]
		? { readonly args?: undefined }
		: { readonly args: Schema<A> };

/**
 * A default key of a command: its text (`mod+shift+t`, `mod+k mod+s`), or with the args it hands the handler and the
 * one kind of device it is for (`platform`: `"mac"` a Mac, `"other"` every other device; left out, every device).
 */
export type KeyBinding = string | { readonly key: string; readonly args?: unknown; readonly platform?: KeyPlatform };

/** The kinds of device a default key may be for: a Mac, or every other. */
export type KeyPlatform = "mac" | "other";

/** A key a change adds: its text, or with the args it hands the handler. */
export type AddedKey = string | { readonly key: string; readonly args?: unknown };

/**
 * What a handler may answer: nothing, a promise (not awaited: its `useAction` shows pending and errors; its value is
 * dropped), or a page Cmd+K opens on (a command that asks first).
 */
// biome-ignore lint/suspicious/noConfusingVoidType: a handler with nothing to answer is a function returning `void`.
export type CommandResult = void | Promise<unknown> | { readonly page: ReactNode };

/** A change to one command's keys: keys added, default keys removed (by their key's text). */
export type KeyChange = { readonly add?: readonly AddedKey[]; readonly remove?: readonly string[] };

/**
 * The key changes in effect, per command id: the device policy's file's, applied to the plugins' defaults, then the
 * Pi's file's, then the person's.
 */
export type KeyRulesValue = {
	readonly admin: ReadonlyMap<string, KeyChange>;
	readonly pi: ReadonlyMap<string, KeyChange>;
	readonly person: ReadonlyMap<string, KeyChange>;
};

/** Every command declared on the page, by id, in plugin order: the first of an id kept, a second reported. */
export type DeclaredCommands = ReadonlyMap<string, TableItem<Command<unknown>>>;

/**
 * What the command menu offers the dispatcher: the page a handler answered, opened in the menu; a command that failed
 * (its promise rejected, or answered a page action's failed `Result`), shown: `error` is the thrown value or the
 * failure's words, which the menu writes for people (`useErrorText`, a page's words as they are).
 */
export type CommandMenuValue = {
	readonly open: (page: ReactNode) => void;
	readonly failed: (command: string, error: unknown) => void;
};

/** The key log: told every press's decision while contributed (the commands plugin's, switched by its command). */
export type KeyLogValue = (event: KeyboardEvent, decision: KeyDecision) => void;

/** The page's declared commands (`command`); served by the base's page facet. */
export const Commands = defineRegistry<readonly Command<unknown>[], DeclaredCommands>("pi.command-declarations", {
	version: 1,
});

/**
 * The key changes in effect (the device policy's file, the Pi's and the person's preference), as the commands plugin
 * merges them: the first contribution; none, the plugins' defaults alone. Served by the base's page facet. Version 2
 * adds `admin` (a version 1 contribution has none).
 */
export const KeyRules = defineRegistry<KeyRulesValue, KeyRulesValue | undefined>("pi.key-rules", { version: 2 });

/** The command menu (the commands plugin's contribution, the first); served by the base's page facet. */
export const CommandMenu = defineRegistry<CommandMenuValue, CommandMenuValue | undefined>("pi.command-menu", {
	version: 1,
});

/**
 * The key log: the first contribution that isn't `undefined` (a log switched off contributes `undefined`, a writable's
 * value, so the press's details are built only while one logs); served by the base's page facet.
 */
export const KeyLog = defineRegistry<KeyLogValue | undefined, KeyLogValue | undefined>("pi.key-log", { version: 1 });

/** Declares `command` on the page (`Commands`) from a web facet; a facet may call it many times. */
export function command<A>(self: FacetSelf, command: Command<A>): void {
	// The registry holds every command whatever its args: their type is the handler's and the schema's alone.
	collect<Command<unknown>>(self, Commands, [command as Command<unknown>]);
}

/**
 * `Commands`' value from its table: every command by id (a second of an id reported, the first in plugin order kept),
 * and each default key that doesn't parse reported (the bindings leave it out).
 */
export function composeCommands(
	table: RegistryTable<readonly Command<unknown>[]>,
	report: ComposeContext["report"],
): DeclaredCommands {
	const declared = collectedByKey(table, (each) => each.id, report);
	for (const { value, plugin } of declared.values()) {
		for (const binding of value.keys ?? []) {
			const parsed = parseKey(typeof binding === "string" ? binding : binding.key);
			if (parsed.kind === "invalid")
				report({ message: `command "${value.id}": a default key is skipped: ${parsed.reason}`, plugins: [plugin] });
		}
	}
	return declared;
}
