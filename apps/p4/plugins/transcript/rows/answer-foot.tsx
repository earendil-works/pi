// The built-in `AnswerFoot`: the row under a finished answer, its actions (Copy, Quote where the host quotes) at its
// start and the time at its end, a large gap under the text (a smaller one on a touch screen), fading in after a
// written-in answer's last letter (rows.module.css).

import type { AnswerFootProps } from "../contract.web.ts";
import styles from "./rows.module.css";

/** The foot over its pieces (see the file's head). */
export function AnswerFootImpl({ arrived, copy, quoteButton, timeNode }: AnswerFootProps) {
	return (
		<div className={styles.answerFoot} data-arrived={arrived ? "" : undefined} data-transcript-answer-foot="">
			<div className={styles.answerActions}>
				{copy}
				{quoteButton}
			</div>
			{timeNode}
		</div>
	);
}
