// In place of the transcript's `list/plain-list.tsx`: the list the address names, its rows as the address wants them.

import { type ReactNode, useCallback, useLayoutEffect } from "react";
import type { AnyRow } from "../plugins/transcript/rows.ts";
import { Block, type BlockRow, useBlockRows } from "./blocks.tsx";
import { LightRow } from "./light-row.tsx";
import { PARAMS } from "./params.ts";
import type { ListProps } from "./plug.ts";
import { GIVEN, PLUG } from "./start.ts";

/** Whether an answer is one row and nothing else; a list that can't draw its blocks inside it draws it so too. */
const AS_ONE = PARAMS.answerRows === "one" || (PARAMS.answerRows !== "blocks" && PLUG?.inside !== true);

/** Whether rows are drawn as the app draws them, with nothing of the bench's around them. */
const AS_THEY_ARE = !PARAMS.numbers && PARAMS.rows !== "static" && AS_ONE;

export function PlainList<R extends { readonly key: string }>(props: ListProps<R>) {
	return AS_ONE ? <Drawn {...props} /> : <Cut {...props} />;
}

/** The rows with every answer cut into its blocks. */
function Cut<R extends { readonly key: string }>(props: ListProps<R>) {
	// The transcript's rows: the switch knows its one caller.
	const rows = useBlockRows(props.rows as unknown as readonly AnyRow[], PARAMS.answerRows === "one" ? "blocks" : PARAMS.answerRows);
	return <Drawn {...props} rows={rows as unknown as readonly R[]} />;
}

function Drawn<R extends { readonly key: string }>(props: ListProps<R>) {
	const { renderRow } = props;
	const drawn = useCallback(
		(row: R, visit: object | undefined): ReactNode => {
			const any = row as unknown as AnyRow | BlockRow;
			const shown =
				PARAMS.rows === "static" ? <LightRow row={any} /> : any.kind === "block" ? <Block row={any} /> : renderRow(row, visit);
			if (!PARAMS.numbers) return shown;
			return (
				<>
					<b className="bench-number">{numberOf(any)}</b>
					{shown}
				</>
			);
		},
		[renderRow],
	);
	useLayoutEffect(() => {
		GIVEN.rows = props.rows;
	}, [props.rows]);
	const plug = PLUG!;
	return <plug.List {...props} renderRow={AS_THEY_ARE ? renderRow : drawn} />;
}

/** A row's number, the same whatever is loaded: its entry's, `live` for what has none yet. */
function numberOf(row: AnyRow | BlockRow): string {
	switch (row.kind) {
		case "activity": {
			const step = row.steps.at(-1)!;
			return String((step.kind === "call" ? step.call.entry : step.entry).id / 3);
		}
		case "edge":
			return "top";
		case "block":
			return `${row.entry ?? "live"}.${row.n}`;
		case "user":
		case "answer":
		case "entry":
		case "marker":
			return String(row.entry.id / 3);
		default:
			return "live";
	}
}
