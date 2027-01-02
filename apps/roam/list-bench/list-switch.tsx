// In place of the transcript's `list/plain-list.tsx`: the list the address names, its rows as the address wants them.

import { type ReactNode, useCallback } from "react";
import type { AnyRow } from "../plugins/transcript/rows.ts";
import { LightRow } from "./light-row.tsx";
import { PARAMS } from "./params.ts";
import type { ListProps } from "./plug.ts";
import { PLUG } from "./start.ts";

export function PlainList<R extends { readonly key: string }>(props: ListProps<R>) {
	const { renderRow } = props;
	const drawn = useCallback(
		(row: R, visit: object | undefined): ReactNode => {
			// The transcript's rows: the switch knows its one caller.
			const any = row as unknown as AnyRow;
			const inner = PARAMS.rows === "light" ? (<LightRow row={any} />) : undefined;
			const shown = inner ?? renderRow(row, visit);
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
	const plug = PLUG!;
	return <plug.List {...props} renderRow={PARAMS.numbers || PARAMS.rows === "light" ? drawn : renderRow} />;
}

/** A row's number, the same whatever is loaded: its entry's, `live` for what has none yet. */
function numberOf(row: AnyRow): string {
	switch (row.kind) {
		case "activity": {
			const step = row.steps.at(-1)!;
			return String((step.kind === "call" ? step.call.entry : step.entry).id / 3);
		}
		case "edge":
			return "top";
		case "user":
		case "answer":
		case "entry":
		case "marker":
			return String(row.entry.id / 3);
		default:
			return "live";
	}
}
