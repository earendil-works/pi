// The conversation's composer, p2 Elanor's dock (plugins/chat/composer.tsx) wired to p3: the field with the attach and
// send controls, and the actions row below with the session's model. p3's transcript takes plain text and a stop; there
// are no uploads, drafts or model picking here yet, so Attach is disabled and the model is only shown.

import { ArrowUpwardIcon, StopIcon } from "@earendil-works/p3/v1/web";
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import styles from "./chat/chat.module.css";
import { useNarrow } from "./chat/media.ts";
import * as Composer from "./ui/composer/index.ts";
import { IconButton } from "./ui/icon-button/icon-button.tsx";
import * as PromptEditor from "./ui/prompt-editor/index.ts";

/** A value without chips: the editor's text runs only. */
type Value = PromptEditor.PromptValue<never>;

const EMPTY: Value = [];
const toText = (value: Value): string =>
	value
		.map((part) => (typeof part === "string" ? part : ""))
		.join("")
		.trim();

/** The composer: writes to `onSend`; `busy` shows Stop (while nothing is written) wired to `onStop`. */
export function RoamComposer(props: {
	readonly busy: boolean;
	readonly readOnly: boolean;
	/** The actions row below the field: the pickers and figures (actions.tsx). */
	readonly actions?: ReactNode;
	readonly placeholder?: string | undefined;
	readonly onSend: (text: string) => void;
	readonly onStop: (() => void) | undefined;
}) {
	const narrow = useNarrow();
	const [value, setValue] = useState<Value>(EMPTY);
	const actions = useRef<PromptEditor.PromptEditorActions<never> | null>(null);
	const text = toText(value);
	const send = (): void => {
		if (props.readOnly || text === "") return;
		props.onSend(text);
		setValue(EMPTY);
		actions.current?.focus();
	};
	const submit = (event: FormEvent): void => {
		event.preventDefault();
		send();
	};
	// What of the dock is below the field: measured as p2 Elanor does (chat.module.css `--dock-under`), so the
	// transcript's content keeps clear of the dock.
	const dock = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const element = dock.current;
		const field = element?.querySelector("form > :has([contenteditable])");
		if (!element || !field) return;
		const measure = (): void => {
			if (document.documentElement.hasAttribute("data-keyboard")) return;
			const under = element.getBoundingClientRect().bottom - field.getBoundingClientRect().bottom;
			(element.parentElement ?? element).style.setProperty("--dock-under", `${Math.max(0, Math.round(under))}px`);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		<div ref={dock} className={styles.dock} data-keyboard-lift="">
			<Composer.Root align={narrow ? "frame" : "text"} onSubmit={submit}>
				<Composer.Field>
					<PromptEditor.Root<never>
						value={value}
						onValueChange={setValue}
						toText={toText}
						onSubmit={send}
						submitShortcut="enter"
						disabled={props.readOnly}
						actionsRef={actions}
					>
						{/* The composer's text part: the editor in its scroll area, with the field's text padding. */}
						<Composer.Prompt
							aria-label="Message"
							placeholder={
								props.placeholder ?? (props.readOnly ? "You can only read this conversation" : "Message Pi…")
							}
						/>
					</PromptEditor.Root>
					<Composer.Controls>
						{/* PORT: p3 has no uploads into a conversation yet; the attach button keeps the composer's face. */}
						<Composer.Attach aria-label="Attach files" disabled onFilesChange={() => {}} />
						{props.busy && text === "" && props.onStop !== undefined ? (
							<IconButton
								key="stop"
								size="medium"
								hierarchy="primary"
								aria-label="Stop"
								onClick={() => props.onStop?.()}
							>
								<StopIcon />
							</IconButton>
						) : (
							<IconButton
								key="send"
								size="medium"
								hierarchy="primary"
								aria-label="Send"
								type="submit"
								disabled={props.readOnly || text === ""}
							>
								<ArrowUpwardIcon />
							</IconButton>
						)}
					</Composer.Controls>
				</Composer.Field>
				{props.actions === undefined ? null : (
					<Composer.Actions className={styles.actions}>{props.actions}</Composer.Actions>
				)}
			</Composer.Root>
		</div>
	);
}
