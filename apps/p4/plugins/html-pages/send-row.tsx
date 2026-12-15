// A page's send in a session's transcript (`PageSend`), the body of its message: the transcript draws the bubble and
// whose it is (the person whose frame sent it), this draws which page sent it (its chip, as a message names a thing,
// opening the page) with the version its frame showed, and the value, as JSON laid out.

import { thingMentionType } from "@earendil-works/p4/v1/mentions";
import { CodeText, useMessages } from "@earendil-works/p4/v1/web";
import { type EntryRendererProps, MessageMention } from "@earendil-works/p4/v1/web/transcript";
import { useMemo } from "react";
import { HtmlPagesKind, type PageSendData } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./pages.module.css";

/** The page kind's mention type: a page's chip. */
const PAGE_MENTION = thingMentionType(HtmlPagesKind).name;

/** A page's send (see the file's head). */
export function PageSendBody({ entry, session }: EntryRendererProps<PageSendData>) {
	const { t } = useMessages(messages);
	const { page, name, version, json } = entry.data;
	const subject = useMemo(() => ({ workspace: session, thing: page }), [session, page]);
	const shown = useMemo(() => laidOut(json), [json]);
	return (
		<div className={styles.send} data-html-pages-send={page}>
			<div className={styles.sendFrom}>
				<MessageMention label={name === "" ? t("kindTitle") : name} subject={subject} type={PAGE_MENTION} />
				<span className={styles.sendVersion}>{t("version", version)}</span>
			</div>
			<pre className={styles.sendValue}>
				<CodeText code={shown} language="json" />
			</pre>
		</div>
	);
}

/** `json` laid out two spaces deep; as it came where it is no JSON (a stored entry is any text). */
function laidOut(json: string): string {
	try {
		return JSON.stringify(JSON.parse(json), null, 2);
	} catch {
		return json;
	}
}
