// In place of the transcript's `answer-code.tsx`: an answer's code block as `?code` wants it.

import { CodeBlock, type MarkdownCodeBlockProps, useMarkdownBlockOpen } from "@earendil-works/elanor-markdown/react";
import { AnswerCodeBlock as Ahead } from "../plugins/transcript/answer-code.tsx";
import { PARAMS } from "./params.ts";

/** As up to 1.13.0 (22547f5154): every coloured word an element for as long as the row is drawn. */
function Spans(props: MarkdownCodeBlockProps) {
	return <CodeBlock {...props} language={useMarkdownBlockOpen() ? null : props.language} />;
}

/** `plain` is `spans` without a highlighter (`main.tsx`). */
export const AnswerCodeBlock = PARAMS.code === "ahead" ? Ahead : Spans;
