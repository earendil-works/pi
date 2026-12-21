// A widget's send in a session's transcript (`WidgetSend`), the body of its message: the transcript draws the bubble and
// whose it is (the person whose frame sent it), this draws which widget sent it (its chip, as a message names a thing,
// opening the widget) with the version its frame showed, and the value, as JSON laid out.

import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { CodeText, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type EntryRendererProps, MessageMention } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { WidgetKind, type WidgetSendData } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./widgets.module.css";

/** The widget kind's mention type: a widget's chip. */
const WIDGET_MENTION = thingMentionType(WidgetKind).name;

/** A widget's send (see the file's head). */
export function WidgetSendBody({ entry, session }: EntryRendererProps<WidgetSendData>) {
	const { t } = useMessages(messages);
	const { widget, name, version, json } = entry.data;
	const subject = useMemo(() => ({ workspace: session, thing: widget }), [session, widget]);
	// The server sends it as compact JSON of a bounded depth (`sends.ts`): two spaces deep for the reader. Stored text
	// all the same: one that doesn't lay out shows as it is.
	const shown = useMemo(() => laidOut(json), [json]);
	return (
		<div className={styles.send} data-html-widgets-send={widget}>
			<div className={styles.sendFrom}>
				<MessageMention label={name} subject={subject} type={WIDGET_MENTION} />
				<span className={styles.sendVersion}>{t("version", version)}</span>
			</div>
			<pre className={styles.sendValue}>
				<CodeText code={shown} language="json" />
			</pre>
		</div>
	);
}

/** `json` laid out two spaces deep, or as it is when it doesn't parse or lay out (stored text: a trust boundary). */
function laidOut(json: string): string {
	try {
		return JSON.stringify(JSON.parse(json), null, 2);
	} catch {
		return json;
	}
}
