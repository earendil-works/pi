// A choice list's rows (the add sheet's kinds, an interface's step): one look for every row, the whole row its button,
// full width, on one grid: the icon, the name at the start (ellipsized, never wrapping into what follows), the muted
// secondary text at the end (a plugin, "Override here", ›), 48 px tall on a phone; a full-width separator under each.

import { useNarrowViewport } from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import styles from "./choice-row.module.css";

/** A list of `ChoiceRow`s. */
export function ChoiceList({ children }: { readonly children: ReactNode }) {
	return <ul className={styles.list}>{children}</ul>;
}

/** One row (see the file's head); `data` its test and probe hooks. */
export function ChoiceRow({
	Icon,
	name,
	end,
	onChoose,
	data,
}: {
	readonly Icon: ComponentType | undefined;
	readonly name: string;
	readonly end?: ReactNode;
	readonly onChoose: () => void;
	readonly data?: Readonly<Record<`data-${string}`, string | undefined>>;
}) {
	const narrow = useNarrowViewport();
	return (
		<li className={styles.item}>
			<button
				className={styles.row}
				data-narrow={narrow ? "" : undefined}
				onClick={onChoose}
				type="button"
				{...data}
			>
				<span className={styles.icon}>{Icon === undefined ? null : <Icon />}</span>
				<span className={styles.name}>{name}</span>
				<span className={styles.end}>{end}</span>
			</button>
		</li>
	);
}
