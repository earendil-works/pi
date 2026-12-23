// One terminal of the pane, drawn live (`terminal-session.ts`).
// Keyed by its terminal and the person's access to its machine: another terminal or another access is another session,
// its failure gone with it. A memo component: the pane's renders (a screen update elsewhere, a refusal) leave it alone.
// A person who may only watch gets no key row, no Paste and no focus in the field (a phone's keyboard would come up for
// nothing), and pans over the program's screen where it is larger than the pane; a person with Use sees it scaled down
// (`terminal-session.ts`).

import { Text } from "@earendil-works/elanor-react";
import type { ConnectionState } from "@earendil-works/pi-roam/v1";
import {
	CommandScope,
	ErrorLine,
	type PlainAccess,
	useAction,
	useCommand,
	useCommandTakes,
	useErrorText,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PasteInTerminal } from "./commands.ts";
import type { TerminalId } from "./contract.ts";
import { KeyRow, NONE, useTouchScreen } from "./key-row.tsx";
import { messages } from "./messages.ts";
import type { TerminalAccess, TerminalRun, Terminals } from "./own.ts";
import styles from "./terminal.module.css";
import { TerminalSession } from "./terminal-session.ts";
import type { StickyModifiers } from "./typed-change.ts";
import type { ViewState } from "./view-connection.ts";

/**
 * What a terminal view shows: the session's `Terminals`, the terminal, its program's run and what the person may do
 * with it; `onState` hears how its connection goes and `offerFit` its Fit (the pane's footer says both), with the
 * terminal it is of: one function each for the pane.
 */
export type TerminalViewProps = {
	readonly terminals: PlainAccess<typeof Terminals>;
	readonly terminal: TerminalId;
	readonly run: TerminalRun;
	readonly access: TerminalAccess;
	readonly onState: (terminal: TerminalId, state: ViewState) => void;
	readonly offerFit: (terminal: TerminalId, fit: (() => void) | undefined) => void;
};

/** One terminal, live (see the file's head). */
export const TerminalView = memo(function TerminalView({
	terminals,
	terminal,
	run,
	access,
	onState,
	offerFit,
}: TerminalViewProps) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const touch = useTouchScreen();
	const area = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const session = useRef<TerminalSession | undefined>(undefined);
	const [state, setState] = useState<ConnectionState>("connecting");
	const [modifiers, setModifiers] = useState<StickyModifiers>(NONE);
	const [pasteNote, setPasteNote] = useState<string>();
	// Why it can't be shown, once it can't (a refusal's words, a load's failure).
	const [failure, setFailure] = useState<{ readonly error: unknown }>();
	// The session reads the key row's modifiers when a key comes, and takes them: written with each change of them (the
	// key row's and the session's own), never in render.
	const held = useRef(modifiers);
	// The run of the language now, for an attach the connection loop asks later.
	const action = useAction(terminals);
	const latestRun = useRef(action.overlap);
	// Whether a command takes a key, as the dispatcher decides now: the session asks at each key the field gets.
	const takes = useCommandTakes();
	const latestTakes = useRef(takes);
	useLayoutEffect(() => {
		latestRun.current = action.overlap;
		latestTakes.current = takes;
	});
	useEffect(() => {
		const started = new TerminalSession({
			access,
			attach: (ctx) => terminals.attach({ terminal }, ctx),
			runOf: () => latestRun.current,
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
			takes: (event) => latestTakes.current(event),
			resize: (size, by, ctx) => terminals.resize({ terminal, ...size, by }, ctx),
			theme: (colors, ctx) => terminals.theme({ terminal, ...colors }, ctx),
			offerFit: (fit) => offerFit(terminal, fit),
			onState: (next) => {
				setState(next);
				onState(terminal, next);
			},
			onFailed: (error) => {
				setFailure({ error });
				onState(terminal, "failed");
			},
		});
		session.current = started;
		started.start();
		return () => {
			started.stop();
			session.current = undefined;
		};
		// `onState` and `offerFit` are the pane's reporters (`useViewConnection`'s): they start no new session.
	}, [terminals, terminal, access, onState, offerFit]);
	const typing = access === "use";
	useFocusOnTap(area, field, session, typing);
	useFocusFromAround(area, field, typing && !touch);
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
		<CommandScope keeps="control-keys">
			<TerminalCommands paste={typing && run.kind === "running" ? paste : undefined} />
			<div
				className={styles.terminal}
				data-terminal={terminal}
				data-terminal-state={run.kind === "ended" ? "ended" : failure === undefined ? state : "failed"}
			>
				<div className={styles.screen} data-watching={typing ? undefined : ""} ref={area}>
					<div className={styles.content} data-terminal-screen="" ref={content} />
					<textarea
						aria-label={t("input")}
						autoCapitalize="off"
						autoComplete="off"
						autoCorrect="off"
						className={styles.field}
						data-terminal-input=""
						readOnly={!typing}
						ref={field}
						spellCheck={false}
					/>
				</div>
				<ErrorLine text={failure === undefined ? undefined : errorText(failure.error)} />
				{pasteNote === undefined ? null : (
					<Text className={styles.line} data-terminal-paste-note="" role="status">
						{pasteNote}
					</Text>
				)}
				{touch && typing && run.kind === "running" ? (
					<KeyRow
						modifiers={modifiers}
						onKey={(input) => session.current?.key(input)}
						onModifiers={(next) => {
							held.current = next;
							setModifiers(next);
						}}
						onPaste={paste}
						within={area}
					/>
				) : null}
			</div>
		</CommandScope>
	);
});

/** The terminal's own commands, in its scope: Paste into terminal while its program runs. */
function TerminalCommands({ paste }: { readonly paste: (() => void) | undefined }) {
	useCommand(PasteInTerminal, paste);
	return null;
}

/**
 * A tap or click on the screen focuses the field while the person types into the terminal (`typing`), unless it
 * selected text or put the field under a finger for its Paste menu. On click, not pointerup: a tap's mousedown follows
 * its pointerup and would take the focus away again.
 */
function useFocusOnTap(
	area: { readonly current: HTMLElement | null },
	field: { readonly current: HTMLTextAreaElement | null },
	session: { readonly current: TerminalSession | undefined },
	typing: boolean,
): void {
	useEffect(() => {
		const element = area.current!;
		if (!typing) return;
		const focus = () => {
			const input = field.current;
			if (input === null || session.current?.menu === true || window.getSelection()?.isCollapsed === false) return;
			// Focused already, maybe with the keyboard hidden (Android's Back): focusing again brings it back.
			if (document.activeElement === input) input.blur();
			input.focus({ preventScroll: true });
		};
		element.addEventListener("click", focus);
		return () => element.removeEventListener("click", focus);
	}, [area, field, session, typing]);
}

/**
 * The focus landing on the focusable element around the screen (its pane's body: an Open terminal from the menu, a pane
 * focused by its key or its tab) goes on to the field, also where it was there before the terminal mounted, so keys
 * and the browser's paste reach the program at once. Not from a press on the screen, which focuses the field on its
 * click unless it selected text (`useFocusOnTap`). Only where it `focuses`: not on a touch screen, where the field's
 * focus raises the on-screen keyboard, and not for a person who only watches.
 */
function useFocusFromAround(
	area: { readonly current: HTMLElement | null },
	field: { readonly current: HTMLTextAreaElement | null },
	focuses: boolean,
): void {
	useEffect(() => {
		const element = area.current!;
		const around = element.parentElement?.closest<HTMLElement>("[tabindex]");
		if (!focuses || around == null) return;
		// Set before the pane's own capture handler focuses its body on the same press.
		let pressed = false;
		const take = () => {
			if (!pressed && document.activeElement === around) field.current?.focus({ preventScroll: true });
		};
		const press = (event: PointerEvent) => {
			pressed = event.target instanceof Node && element.contains(event.target);
		};
		const release = () => {
			pressed = false;
		};
		take();
		around.addEventListener("focus", take);
		window.addEventListener("pointerdown", press, { capture: true });
		window.addEventListener("pointerup", release, { capture: true });
		window.addEventListener("pointercancel", release, { capture: true });
		return () => {
			around.removeEventListener("focus", take);
			window.removeEventListener("pointerdown", press, { capture: true });
			window.removeEventListener("pointerup", release, { capture: true });
			window.removeEventListener("pointercancel", release, { capture: true });
		};
	}, [area, field, focuses]);
}
