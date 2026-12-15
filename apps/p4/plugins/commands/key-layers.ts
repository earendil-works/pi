// What the keys editor builds on (target §21, "Commands and keys"): the declared commands (`Commands`), and the layers
// it shows: the Pi's file's changes as the page has them in effect (`KeyRules`, the commands plugin's merge), and the
// person's own entries as the editor holds them, so a change the editor writes shows at once, also before the merge
// follows it.

import { useRegistry } from "@earendil-works/p4/v1/web";
import { Commands, type DeclaredCommands, type KeyRulesValue } from "@earendil-works/p4/v1/web/kit";
import { useMemo } from "react";
import type { StoredChanges } from "./own.ts";

/** The key changes the editor builds its rows from: the Pi's in effect, the person's entries `entries`. */
export function useRules(rules: KeyRulesValue | undefined, entries: StoredChanges): KeyRulesValue {
	const pi = rules?.pi ?? NONE;
	return useMemo(() => ({ pi, person: new Map(Object.entries(entries)) }), [pi, entries]);
}

/** No change of the Pi's. */
const NONE: KeyRulesValue["pi"] = new Map();

/** The page's declared commands; none while nothing contributes yet. */
export function useDeclaredCommands(): DeclaredCommands {
	return useRegistry(Commands) ?? NO_COMMANDS;
}

const NO_COMMANDS: DeclaredCommands = new Map();
