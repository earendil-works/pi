// A command's keys for the components that show or listen for them themselves (target §21, "Commands and keys"):
// `useKeyMatch` for a widget whose own keys are a command's (the composer's Send: its meaning depends on the widget's
// state, so the widget listens, and the keys stay the person's to change); `useCommandTakes` for a widget that takes
// keys itself (the terminal), asking the dispatcher's own decision (`decide`) whether a command takes a press, so it
// leaves such a press alone; `useCommandKeys` for a command's keys written on a button's tooltip. Each answers from the
// bindings built once per change (`bindingsOf`), and keeps its identity while the command's keys stay. Browser only.

import { useRegistry } from "@earendil-works/chord/react";
import { useCallback, useMemo } from "react";
import { type Command, Commands, KeyRules } from "./commands.ts";
import { type BoundKey, bindingsOf } from "./key-bindings.ts";
import { decide, takes } from "./key-dispatch.ts";
import { appleDevice, isModifierKey, keyLabel, pressedOf, stepMatches } from "./key-events.ts";
import { pendingOf } from "./pending-key.ts";
import { scopesOf } from "./scope-walk.ts";

/** No key in effect. */
const NO_KEYS: readonly BoundKey[] = [];

/**
 * For a widget listening for a command's keys itself: whether `event` is one of the command's keys now (a one-step key;
 * a two-step key is the dispatcher's). One function while the command's keys stay.
 */
export function useKeyMatch(command: Command<unknown>): (event: KeyboardEvent) => boolean {
	const keys = useCommandBindings(command);
	return useMemo(() => {
		const apple = appleDevice();
		return (event: KeyboardEvent) => {
			if (keys === NO_KEYS || isModifierKey(event.key)) return false;
			const pressed = pressedOf(event);
			return keys.some(({ steps }) => steps.length === 1 && stepMatches(steps[0], pressed, apple));
		};
	}, [keys]);
}

/**
 * For a widget that takes keys itself (the terminal): whether the dispatcher would take `event` from where the focus
 * is (run a command, or wait for a two-step key's next press). The widget leaves such a press alone (no
 * `preventDefault`), and the dispatcher takes it. One function while the declarations and the rules stay.
 */
export function useCommandTakes(): (event: KeyboardEvent) => boolean {
	const commands = useRegistry(Commands);
	const rules = useRegistry(KeyRules);
	return useCallback(
		(event: KeyboardEvent) =>
			takes(
				decide(event, {
					commands,
					rules,
					scopes: scopesOf(window),
					pending: pendingOf(window).pending,
					apple: appleDevice(),
					focused: document.activeElement,
					traced: false,
				}),
			),
		[commands, rules],
	);
}

/** The keys in effect for a command on this device, written for people ("⇧⌘T", "Ctrl+Shift+T"); null: none. */
export function useCommandKeys(command: Command<unknown>): string | null {
	const keys = useCommandBindings(command);
	return useMemo(() => {
		const first = keys[0];
		return first === undefined ? null : keyLabel(first.steps, appleDevice());
	}, [keys]);
}

/** `command`'s keys in effect on this device, the person's first: the same array while they stay. */
function useCommandBindings(command: Command<unknown>): readonly BoundKey[] {
	const commands = useRegistry(Commands);
	const rules = useRegistry(KeyRules);
	return bindingsOf(commands, rules, appleDevice()).byCommand.get(command.id) ?? NO_KEYS;
}
