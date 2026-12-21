// The instructions kind's make form: the text to start with, from the instructions it overrides when the add sheet gives
// one (Override here: a copy to edit, the one from above disabled here), else empty.

import { Field, TextArea } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { type MakeProps, useMakeState, useMessages, useOverriddenStart } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { InstructionsKind } from "./contract.ts";
import styles from "./instructions.module.css";
import { messages } from "./messages.ts";

/** What the make form hands over. */
type Props = MakeProps<{ readonly text: string }>;

/** The make form: the text starting from the instructions it overrides when given, else empty. */
export function InstructionsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start="" /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s text, as `useOverriddenStart` keeps it: the first read, also once it can't be
 * read any more, or empty where it can't be read from the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(InstructionsKind, props.workspace, thing, TEXT, (data) => data.text, "");
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** What the form starts from: the text. */
const TEXT = ["text"] as const;

/** The make form over the text `start`: one text area, each change telling the frame. */
function MakeForm({ onState, start, blocked, prefill }: Props & { readonly start: string }) {
	const { t } = useMessages(messages);
	const [text, setText] = useState(prefill?.text ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { text } }), [text]);
	return (
		<Field.Root className={styles.field}>
			<Field.Label>{t("text")}</Field.Label>
			<TextArea
				data-instructions-make=""
				disabled={blocked}
				onValueChange={(value: string) => setText(value)}
				rows={10}
				value={text}
			/>
		</Field.Root>
	);
}
