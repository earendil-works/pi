// The widget kind's make form: a person makes a widget from HTML they paste (an agent makes one with its make tool).
// Ready once the field holds anything; the size is the store's to check (2 MiB of UTF-8).

import { TextArea } from "@earendil-works/elanor-react";
import { type MakeProps, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import styles from "./widgets.module.css";

/** The make form (see the file's head). */
export function WidgetMake({ onState, prefill }: MakeProps<{ html: string }>) {
	const { t } = useMessages(messages);
	const [html, setHtml] = useState(prefill?.html ?? "");
	useMakeState(
		onState,
		() => (html.trim() === "" ? { kind: "missing", line: t("makeMissing") } : { kind: "ready", input: { html } }),
		[html, t],
	);
	return (
		<div className={styles.make} data-html-widgets-make="">
			<TextArea aria-label={t("makeHtml")} onValueChange={(value: string) => setHtml(value)} value={html} />
		</div>
	);
}
