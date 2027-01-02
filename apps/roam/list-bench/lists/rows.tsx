// All rows, each in its wrapper, in the conversation's column: what the simple lists share.

import { memo, type ReactNode, type RefObject } from "react";
import column from "../../plugins/transcript/column.module.css";
import type { ListProps } from "../plug.ts";
import styles from "./stays.module.css";

export function Rows<R extends { readonly key: string }>(
	props: ListProps<R> & { readonly box: RefObject<HTMLDivElement | null> },
) {
	return (
		<div className={column.host}>
			<div className={`${styles.content} ${column.column}`} data-selectable="" ref={props.box}>
				{props.rows.map((row) => (
					<Row key={row.key} renderRow={props.renderRow} row={row} />
				))}
			</div>
		</div>
	);
}

const Row = memo(function Row<R extends { readonly key: string }>(props: {
	readonly row: R;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
}) {
	return (
		<div className={styles.row} data-row-key={props.row.key}>
			{props.renderRow(props.row, undefined)}
		</div>
	);
}) as <R extends { readonly key: string }>(props: {
	readonly row: R;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
}) => ReactNode;
