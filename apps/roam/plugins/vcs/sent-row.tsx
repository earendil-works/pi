// A person's review comments in a session's transcript (`ReviewComments`), the body of their message: the transcript
// draws the bubble and whose it is, this draws each comment: its file and lines, the lines' text as the person saw them,
// and what they say.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { dedented, useLinesText } from "./comments.tsx";
import type { ReviewCommentsData } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./vcs.module.css";

/** A person's review comments (see the file's head). */
export function ReviewCommentsBody({ entry }: EntryRendererProps<ReviewCommentsData>) {
	const { t } = useMessages(messages);
	const linesText = useLinesText();
	const { comments } = entry.data;
	return (
		<div className={styles.sent} data-vcs-sent={comments.length}>
			<Text className={styles.note}>{t("sentComments", comments.length)}</Text>
			<ul className={styles.sentList}>
				{comments.map((comment) => (
					<li className={styles.sentItem} key={comment.comment}>
						<Text
							className={styles.threadWhere}
						>{`${comment.path} · ${linesText(comment.line, comment.endLine)}`}</Text>
						{comment.quote.length > 0 ? <pre className={styles.quote}>{dedented(comment.quote)}</pre> : null}
						<div className={styles.commentBody}>
							<Markdown text={comment.body} />
						</div>
					</li>
				))}
			</ul>
		</div>
	);
}
