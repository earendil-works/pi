// The composer's row of keys over a phone's on-screen keyboard (`useKeyRow`). A key acts as a hardware keyboard's does in
// the field, so the field, its editor, and its lists handle it as any other.

import { Composer } from "@earendil-works/elanor-react";
import { useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type HostKey, useKeyRow } from "@earendil-works/pi-roam/v1/web/host-bridge";
import { type RefObject, useCallback, useMemo, useSyncExternalStore } from "react";
import { ComposerParts } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** A trigger's key: its id is this with its character after it. */
const TRIGGER = "trigger:";

/** The keys pressed in the field, by the row's id. */
const PRESSED: Readonly<Record<string, string>> = {
	tab: "Tab",
	esc: "Escape",
	left: "ArrowLeft",
	up: "ArrowUp",
	down: "ArrowDown",
	right: "ArrowRight",
};

/** How a caret key moves the caret where nothing took its press. */
const MOVES: Readonly<Record<string, readonly [direction: string, granularity: string]>> = {
	left: ["left", "character"],
	right: ["right", "character"],
	up: ["backward", "line"],
	down: ["forward", "line"],
};

/** The row for the field inside `field`; `stops`: Escape would stop the run now (nothing written). */
export function ComposerKeyRow({
	field,
	stoppable,
}: {
	readonly field: RefObject<HTMLDivElement | null>;
	readonly stoppable: boolean;
}) {
	const { t } = useMessages(messages);
	const { empty } = Composer.useStatus();
	const triggers = useTriggers(empty);
	const listed = useListOpen(field);
	const stops = stoppable && empty;
	const keys = useMemo((): readonly HostKey[] => {
		const esc: HostKey = { id: "esc", label: t("keyEsc") };
		const arrow = (id: "left" | "up" | "down" | "right", label: string): HostKey => ({
			id,
			label,
			symbol: `arrow.${id}`,
			repeats: true,
		});
		const up = arrow("up", t("keyUp"));
		const down = arrow("down", t("keyDown"));
		if (listed) return [{ id: "tab", label: t("keyTab") }, esc, up, down];
		return [
			...triggers.map((character): HostKey => ({ id: `${TRIGGER}${character}`, label: character })),
			...(stops ? [esc] : []),
			// Nothing written: the caret has nowhere to go.
			...(empty ? [] : [arrow("left", t("keyLeft")), up, down, arrow("right", t("keyRight"))]),
		];
	}, [t, triggers, listed, stops, empty]);
	const onKey = useCallback(
		(id: string) => {
			const prompt = promptIn(field);
			if (prompt === null) return;
			if (id.startsWith(TRIGGER)) type(id.slice(TRIGGER.length));
			else press(prompt, id);
		},
		[field],
	);
	useKeyRow(field, keys, onKey);
	return null;
}

/** The characters that open a completion, in the order their parts come; those only at a message's start, while `empty`. */
function useTriggers(empty: boolean): readonly string[] {
	const parts = useRegistry(ComposerParts);
	return useMemo(() => {
		const characters = new Set<string>();
		for (const { value } of parts?.values() ?? [])
			if (value.slot === "suggestions" && (empty || value.trigger.position !== "start"))
				characters.add(value.trigger.character);
		return [...characters];
	}, [parts, empty]);
}

/** Whether a completion's list is open at the caret: the prompt says so with an attribute. */
function useListOpen(field: RefObject<HTMLDivElement | null>): boolean {
	const subscribe = useCallback(
		(changed: () => void) => {
			const prompt = promptIn(field);
			if (prompt === null) return () => {};
			const observer = new MutationObserver(changed);
			observer.observe(prompt, { attributeFilter: ["data-popup-open"] });
			return () => observer.disconnect();
		},
		[field],
	);
	return useSyncExternalStore(subscribe, () => promptIn(field)?.hasAttribute("data-popup-open") === true);
}

/** The text's element inside `field`. */
function promptIn(field: RefObject<HTMLDivElement | null>): HTMLElement | null {
	return field.current?.querySelector<HTMLElement>("[data-message]") ?? null;
}

/** Types `character` at the caret as a keyboard would, with a space before it inside a word, where it opens no list. */
function type(character: string): void {
	const selection = getSelection();
	const { anchorNode: at, anchorOffset: offset } = selection ?? { anchorNode: null, anchorOffset: 0 };
	const before =
		selection?.isCollapsed && at?.nodeType === Node.TEXT_NODE ? (at.nodeValue ?? "").charAt(offset - 1) : "";
	// The one call that edits a focused field as typing does, its undo and its input events included.
	document.execCommand("insertText", false, before.trim() === "" ? character : ` ${character}`);
}

/** Presses the row's key `id` in `prompt`: for whatever takes it there (a list, the run's Stop), else the caret moves. */
function press(prompt: HTMLElement, id: string): void {
	const key = PRESSED[id];
	if (key === undefined) return;
	const taken = !prompt.dispatchEvent(
		new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }),
	);
	prompt.dispatchEvent(new KeyboardEvent("keyup", { key, code: key, bubbles: true, cancelable: true }));
	const move = MOVES[id];
	// A press a script makes has no default of the browser's.
	if (!taken && move !== undefined) getSelection()?.modify("move", ...move);
}
