// The keys a touch screen's keyboard lacks, under the terminal in two rows that fit a phone: Ctrl and Alt (sticky: they
// stay down for the next key or character, then let go; a held one shows filled), Esc, Tab and Paste, then the arrows.
// Elanor's ghost buttons, as the page's other tool rows. Every button keeps the
// focus (and the on-screen keyboard) in the terminal's field.

import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useSyncExternalStore } from "react";
import type { KeyInput } from "./ghostty.ts";
import { messages } from "./messages.ts";
import styles from "./terminal.module.css";
import type { StickyModifiers } from "./typed-change.ts";

/** What the row sends to, and its sticky modifiers' state. */
export type KeyRowProps = {
	readonly modifiers: StickyModifiers;
	readonly onModifiers: (modifiers: StickyModifiers) => void;
	/** A key, with the sticky modifiers held. */
	readonly onKey: (input: KeyInput) => void;
	readonly onPaste: () => void;
};

/** A key of the row: its message, the key it presses, and what it shows (`""`: its message). */
type RowKey = {
	readonly label: "esc" | "tabKey" | "left" | "down" | "up" | "right";
	readonly code: string;
	readonly glyph: string;
};

/** The keys of the first row after Ctrl and Alt. */
const NAMED: readonly RowKey[] = [
	{ label: "esc", code: "Escape", glyph: "" },
	{ label: "tabKey", code: "Tab", glyph: "" },
];

/** The second row: the arrows. */
const ARROWS: readonly RowKey[] = [
	{ label: "left", code: "ArrowLeft", glyph: "←" },
	{ label: "up", code: "ArrowUp", glyph: "↑" },
	{ label: "down", code: "ArrowDown", glyph: "↓" },
	{ label: "right", code: "ArrowRight", glyph: "→" },
];

/** The key row (see the file's head). */
export function KeyRow({ modifiers, onModifiers, onKey, onPaste }: KeyRowProps) {
	const { t } = useMessages(messages);
	const { ctrl, alt } = modifiers;
	const press = (key: RowKey) => (
		<Button
			aria-label={t(key.label)}
			className={styles.key}
			data-terminal-key={key.code}
			density="compact"
			hierarchy="tertiary"
			key={key.code}
			onClick={() => {
				onKey({ code: key.code, key: key.code, ctrl, alt });
				onModifiers(NONE);
			}}
			onPointerDown={keepFocus}
		>
			{key.glyph === "" ? t(key.label) : key.glyph}
		</Button>
	);
	return (
		<div aria-label={t("keys")} className={styles.keys} data-terminal-keys="" role="toolbar">
			<Button
				aria-pressed={ctrl}
				className={styles.key}
				data-terminal-key="ctrl"
				density="compact"
				hierarchy={ctrl ? "secondary" : "tertiary"}
				onClick={() => onModifiers({ ctrl: !ctrl, alt })}
				onPointerDown={keepFocus}
			>
				{t("ctrl")}
			</Button>
			<Button
				aria-pressed={alt}
				className={styles.key}
				data-terminal-key="alt"
				density="compact"
				hierarchy={alt ? "secondary" : "tertiary"}
				onClick={() => onModifiers({ ctrl, alt: !alt })}
				onPointerDown={keepFocus}
			>
				{t("alt")}
			</Button>
			{NAMED.map(press)}
			<Button
				className={styles.key}
				data-terminal-paste=""
				density="compact"
				hierarchy="tertiary"
				onClick={onPaste}
				onPointerDown={keepFocus}
			>
				{t("paste")}
			</Button>
			{ARROWS.map(press)}
		</div>
	);
}

/** No sticky modifier held. */
export const NONE: StickyModifiers = { ctrl: false, alt: false };

/** Keeps the focus where it is (the terminal's field, and with it the on-screen keyboard). */
function keepFocus(event: ReactPointerEvent): void {
	event.preventDefault();
}

/** Whether the device's main pointer is a finger: the key row shows. */
export function useTouchScreen(): boolean {
	return useSyncExternalStore(subscribeCoarse, coarseNow);
}

/** A finger as the main pointer. */
const COARSE = "(pointer: coarse)";

function coarseNow(): boolean {
	return matchMedia(COARSE).matches;
}

function subscribeCoarse(changed: () => void): () => void {
	const query = matchMedia(COARSE);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
}
