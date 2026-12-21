// A person's comments in a session's transcript (`DocumentComments`), the body of their message: the transcript draws
// the bubble and whose it is, this draws which document they are on (its chip, as a message names a thing, opening it)
// and each comment: the document's words it is about (as the server read them at the send), or that they were deleted,
// and what it says. An entry stored before documents had a live text draws the same (its version is not shown).

import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type EntryRendererProps, MessageMention } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { rowKeys } from "./comments.tsx";
import { type DocumentCommentsData, DocumentKind } from "./contract.ts";
import styles from "./documents.module.css";
import { messages } from "./messages.ts";

/** The document kind's mention type: a document's chip. */
const DOCUMENT_MENTION = thingMentionType(DocumentKind).name;

/** A person's comments on a document (see the file's head). */
export function DocumentCommentsBody({ entry, session }: EntryRendererProps<DocumentCommentsData>) {
	const { t } = useMessages(messages);
	const { document, name, comments } = entry.data;
	const subject = useMemo(() => ({ workspace: session, thing: document }), [session, document]);
	const keys = useMemo(() => rowKeys(comments.map(({ quote, text }) => `${quote}\n${text}`)), [comments]);
	return (
		<div className={styles.sent} data-markdown-documents-sent={document}>
			<div className={styles.sentFrom}>
				<MessageMention label={name} subject={subject} type={DOCUMENT_MENTION} />
			</div>
			<ul className={styles.drafts}>
				{comments.map(({ quote, deleted, text }, index) => (
					<li className={styles.draftBody} key={keys[index]}>
						{deleted ? (
							<span className={styles.faded} data-markdown-documents-sent-deleted="">
								{t("deleted")}
							</span>
						) : (
							<span className={styles.quote}>{quote}</span>
						)}
						<span>{text}</span>
					</li>
				))}
			</ul>
		</div>
	);
}
