// A row with as little in it as can be: an answer's or a message's Markdown as static HTML in the app's own type, code
// uncoloured, no button, no chip, no fade; a run's steps as one line. What is still being written stays the app's.

import { Prose } from "@earendil-works/elanor-react";
import { marked } from "marked";
import { memo } from "react";
import { answerOf, contentOf, saidOf, textOf } from "../plugins/transcript/content.ts";
import type { AnyRow } from "../plugins/transcript/rows.ts";
import { RowView } from "../plugins/transcript/rows/row-view.tsx";
import { Block, type BlockRow } from "./blocks.tsx";

export const LightRow = memo(function LightRow({ row }: { readonly row: AnyRow | BlockRow }) {
	switch (row.kind) {
		case "block":
			if (row.open) return <Block row={row} />;
			return (
				<div className="bench-block" data-gap={row.gap}>
					<Html text={row.text} />
				</div>
			);
		case "answer":
			return <Html text={answerOf(row.entry.model![0] as never).text} />;
		case "user":
			return (
				<div className="bench-said">
					<Html text={textOf(saidOf(row.entry, contentOf(row.entry)).content)} />
				</div>
			);
		case "activity":
			if (row.state === "settled") return <p className="bench-steps">{`${row.steps.length} steps`}</p>;
			break;
	}
	return <RowView row={row} />;
});

function Html({ text }: { readonly text: string }) {
	return (
		<Prose>
			<div className="bench-light" dangerouslySetInnerHTML={{ __html: marked.parse(text, { async: false }) }} />
		</Prose>
	);
}
