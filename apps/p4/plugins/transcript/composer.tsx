// The composer's field (`Composer`, target §18), on Elanor's `Composer` (Max's Composer spec, p3's composer ported):
// Enter sends and Shift+Enter adds a line (never while an input method composes: Elanor's rule); the text empties at
// once, and a refused send comes back with its reason in a notice above the field, before what was written since; Stop
// takes Send's place while the agent works for a holder with Stop and only while the field is empty, and Escape
// stops then too (not while something is written). The draft lives in page state for the page's life, under its key. Its layout, focus and keyboard rules and
// drafts kept across reloads are ERNDL-1325's.

import { type ComposerSubmitDetails, type ComposerValue, Composer as Elanor } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT } from "@earendil-works/p4/v1";
import { useErrorText, useMessages, usePageState } from "@earendil-works/p4/v1/web";
import { type ReactNode, useRef } from "react";
import styles from "./composer.module.css";
import type { ComposerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { Notice } from "./stand-ins/notice.tsx";

/** An empty draft. */
const EMPTY: ComposerValue = [];

/** The composer's text: chips (none yet: ERNDL-990) by their labels. */
const toText = (value: ComposerValue) => Elanor.valueToText(value, (chip) => chip.label);

/** The composer's field (see the file's head). */
export function ComposerField(props: ComposerProps) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [value, setValue] = usePageState<ComposerValue>(`transcript.draft:${props.draft}`, EMPTY);
	const [refused, setRefused] = usePageState<string | undefined>(`transcript.refused:${props.draft}`, undefined);
	// The latest props and value for the handlers: a refusal comes back before what was written since.
	const latest = useRef({ props, value });
	latest.current = { props, value };
	const onSubmit = (message: ComposerValue, _details: ComposerSubmitDetails) => {
		// Enter submits even with nothing written: an empty message is dropped here.
		const text = toText(message).trim();
		if (text === "") return;
		setValue(EMPTY);
		setRefused(undefined);
		latest.current.props.send(text, BACKGROUND_CONTEXT).catch((error: unknown) => {
			const since = toText(latest.current.value);
			setValue([since === "" ? text : `${text}\n${since}`]);
			setRefused(errorText(error));
		});
	};
	const stop = () => {
		void latest.current.props.stop?.(BACKGROUND_CONTEXT).catch((error: unknown) => setRefused(errorText(error)));
	};
	return (
		<Elanor.Root toText={toText} value={value} onValueChange={(next) => setValue(next)} onSubmit={onSubmit}>
			<StoppingPanel stop={props.stop === undefined ? undefined : stop}>
				<Elanor.Header>
					{refused === undefined ? null : (
						<Notice onClose={() => setRefused(undefined)} closeLabel={t("dismiss")}>
							{refused}
						</Notice>
					)}
				</Elanor.Header>
				<Elanor.InputGroup data-composer-field="">
					<Elanor.Prompt aria-label={t("message")} data-message="" placeholder={t("placeholder")} />
					<Elanor.Controls>
						<SendOrStop stop={props.stop === undefined ? undefined : stop} />
					</Elanor.Controls>
				</Elanor.InputGroup>
				{props.footer === undefined ? null : <Elanor.Footer data-composer-footer="">{props.footer}</Elanor.Footer>}
			</StoppingPanel>
		</Elanor.Root>
	);
}

/**
 * The composer's panel, where Escape stops the run under Stop's own rule: only when `stop` is given (the agent works,
 * the holder has Stop) and the field is empty (Elanor's `empty`, the same the button reads: a space is something
 * written). An open popup takes Escape first (it is handled on bubbling).
 */
function StoppingPanel({ stop, children }: { readonly stop: (() => void) | undefined; readonly children: ReactNode }) {
	const { empty } = Elanor.useStatus();
	return (
		<Elanor.Panel
			className={styles.panel}
			data-composer=""
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented || stop === undefined || !empty) return;
				event.preventDefault();
				stop();
			}}
		>
			{children}
		</Elanor.Panel>
	);
}

/** Stop while the agent works and nothing is written (a press meant for Stop never sends), else Send. */
function SendOrStop({ stop }: { readonly stop: (() => void) | undefined }) {
	const { empty } = Elanor.useStatus();
	return stop !== undefined && empty ? (
		<Elanor.Stop key="stop" data-composer-stop="" onClick={stop} />
	) : (
		<Elanor.Submit key="send" data-composer-send="" />
	);
}
