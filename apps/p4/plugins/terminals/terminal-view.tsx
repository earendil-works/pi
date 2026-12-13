// One terminal of the pane, drawn live (`terminal-session.ts`): its screen with the hidden field, under it a note when
// the clipboard can't be read, and on a touch screen
// the key row. A tap or click focuses the field (and opens the on-screen keyboard) unless it selected text to copy.
// Keyed by its terminal: another terminal is another session. A memo component: the pane's renders (a screen update
// elsewhere, a refusal) leave it alone.

import { Text } from "@earendil-works/elanor-react";
import type { ConnectionState } from "@earendil-works/p4/v1";
import { type PlainAccess, useMessages } from "@earendil-works/p4/v1/web";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { TerminalId } from "./contract.ts";
import { KeyRow, NONE, useTouchScreen } from "./key-row.tsx";
import { messages } from "./messages.ts";
import type { TerminalRun, Terminals } from "./own.ts";
import styles from "./terminal.module.css";
import { TerminalSession } from "./terminal-session.ts";
import type { StickyModifiers } from "./typed-change.ts";

/**
 * What a terminal view shows: the session's `Terminals`, the terminal and its program's run; `onState` hears how its
 * connection goes (the pane's footer says it), with the terminal it is of: one function for the pane.
 */
export type TerminalViewProps = {
	readonly terminals: PlainAccess<typeof Terminals>;
	readonly terminal: TerminalId;
	readonly run: TerminalRun;
	readonly onState: (terminal: TerminalId, state: ConnectionState) => void;
};

/** One terminal, live (see the file's head). */
export const TerminalView = memo(function TerminalView({ terminals, terminal, run, onState }: TerminalViewProps) {
	const { t } = useMessages(messages);
	const touch = useTouchScreen();
	const area = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const session = useRef<TerminalSession | undefined>(undefined);
	const [state, setState] = useState<ConnectionState>("connecting");
	const [modifiers, setModifiers] = useState<StickyModifiers>(NONE);
	const [pasteNote, setPasteNote] = useState<string>();
	// The session reads the key row's modifiers when a key comes, and takes them.
	const held = useRef(modifiers);
	held.current = modifiers;
	// The session reports to the latest `onState`; a new one starts no new session.
	const report = useRef(onState);
	report.current = onState;
	useEffect(() => {
		const started = new TerminalSession({
			attach: (ctx) => terminals.attach({ terminal }, ctx),
			area: area.current!,
			content: content.current!,
			field: field.current!,
			modifiers: () => {
				const now = held.current;
				if (now.ctrl || now.alt) {
					held.current = NONE;
					setModifiers(NONE);
				}
				return now;
			},
			onState: (next) => {
				setState(next);
				report.current(terminal, next);
			},
		});
		session.current = started;
		started.start();
		return () => {
			started.stop();
			session.current = undefined;
		};
	}, [terminals, terminal]);
	useFocusOnTap(area, field, session);
	const paste = useCallback(() => {
		navigator.clipboard.readText().then(
			(text) => {
				setPasteNote(undefined);
				session.current?.paste(text);
			},
			() =>
				setPasteNote(
					touch
						? t("pasteTouch")
						: t("pasteKey", /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘V" : "Ctrl+Shift+V"),
				),
		);
	}, [t, touch]);
	return (
		<div
			className={styles.terminal}
			data-terminal={terminal}
			data-terminal-state={run.kind === "ended" ? "ended" : state}
		>
			<div className={styles.screen} ref={area}>
				<div className={styles.content} data-terminal-screen="" ref={content} />
				<textarea
					aria-label={t("input")}
					autoCapitalize="off"
					autoComplete="off"
					autoCorrect="off"
					className={styles.field}
					data-terminal-input=""
					ref={field}
					spellCheck={false}
				/>
			</div>
			{pasteNote === undefined ? null : (
				<Text className={styles.line} data-terminal-paste-note="" role="status">
					{pasteNote}
				</Text>
			)}
			{touch && run.kind === "running" ? (
				<KeyRow
					modifiers={modifiers}
					onKey={(input) => session.current?.key(input)}
					onModifiers={(next) => {
						held.current = next;
						setModifiers(next);
					}}
					onPaste={paste}
				/>
			) : null}
		</div>
	);
});

/**
 * A tap or click on the screen focuses the field, unless it selected text or put the field under a finger for its Paste
 * menu. On click, not pointerup: a tap's mousedown follows its pointerup and would take the focus away again.
 */
function useFocusOnTap(
	area: { readonly current: HTMLElement | null },
	field: { readonly current: HTMLTextAreaElement | null },
	session: { readonly current: TerminalSession | undefined },
): void {
	useEffect(() => {
		const element = area.current!;
		const focus = () => {
			const input = field.current;
			if (input === null || session.current?.menu === true || window.getSelection()?.isCollapsed === false) return;
			// Focused already, maybe with the keyboard hidden (Android's Back): focusing again brings it back.
			if (document.activeElement === input) input.blur();
			input.focus({ preventScroll: true });
		};
		element.addEventListener("click", focus);
		return () => element.removeEventListener("click", focus);
	}, [area, field, session]);
}
