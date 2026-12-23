// The keys a touch screen's keyboard lacks, under the terminal in two rows that fit a phone; in a phone app that draws
// a row over its own keyboard (`useKeyRow`), there instead, while the terminal's field has the focus.
// Every button keeps the focus (and the on-screen keyboard) in the terminal's field.

import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type HostKey, useHostSupport, useKeyRow } from "@earendil-works/pi-roam/v1/web/host-bridge";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { useMemo, useSyncExternalStore } from "react";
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
	/** What holds the terminal's field: the app's row shows while the focus is in it. */
	readonly within: RefObject<HTMLElement | null>;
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
export function KeyRow(props: KeyRowProps) {
	return useHostSupport("keys") === "native" ? <HostKeyRow {...props} /> : <PageKeyRow {...props} />;
}

/** The app's row over the keyboard: the page's keys, an arrow held repeating. */
function HostKeyRow({ modifiers, onModifiers, onKey, onPaste, within }: KeyRowProps) {
	const { t } = useMessages(messages);
	const { ctrl, alt } = modifiers;
	const keys = useMemo(
		(): readonly HostKey[] => [
			{ id: "Escape", label: t("esc") },
			{ id: "Tab", label: t("tabKey") },
			{ id: "ctrl", label: t("ctrl"), pressed: ctrl },
			{ id: "alt", label: t("alt"), pressed: alt },
			...ARROWS.map(
				({ code, label }): HostKey => ({
					id: code,
					label: t(label),
					symbol: `arrow.${label}`,
					repeats: true,
				}),
			),
			{ id: "paste", label: t("paste"), symbol: "doc.on.clipboard" },
		],
		[t, ctrl, alt],
	);
	useKeyRow(within, keys, (id) => {
		switch (id) {
			case "ctrl":
				return onModifiers({ ctrl: !ctrl, alt });
			case "alt":
				return onModifiers({ ctrl, alt: !alt });
			case "paste":
				return onPaste();
			default:
				onKey({ code: id, key: id, ctrl, alt });
				onModifiers(NONE);
		}
	});
	return null;
}

/** The page's own two rows under the terminal. */
function PageKeyRow({ modifiers, onModifiers, onKey, onPaste }: KeyRowProps) {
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
