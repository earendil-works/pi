// A redesign of the row under a finished answer (test code): `AnswerFoot` replaced through `Components` with
// `replaces`, drawing its own row from the data and the copy piece: Copy, then the time right after it, no Quote; the
// answer's key and Markdown, and whether quoting is offered, on its element.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, type AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(AnswerFoot, MyFoot, { replaces: true })]);
});

/** The replaced row. */
function MyFoot({ answer, time, quote, copy }: AnswerFootProps) {
	return (
		<div
			data-test-my-foot={answer.key}
			data-test-markdown={answer.markdown}
			data-test-quotes={quote === null ? "no" : "yes"}
		>
			{copy}
			{time === null ? null : <time dateTime={time.dateTime}>{time.label}</time>}
		</div>
	);
}
