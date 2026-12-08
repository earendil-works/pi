// A list's rows in one look (`/v1/web`; the add sheet's kinds, the chrome's sheet, the settings sheet's entries): the
// whole row its control, full width, on one grid: the icon, the name at the start (ellipsized, never wrapping into what
// follows), the muted end (a plugin, "Override here", a summary, ›, ✓), 48 px tall on a phone; a full-width separator
// under each. A row with `href` is a link (a plain click navigates on the page, a modified one is the browser's), else a
// button; `current` marks where the person is; `depth` indents it a step per level (a path); `disabled` holds a button
// (a call out). A list's rows with no icon (a settings list, a menu) start their names at the row's edge.

import { followLink, useLinkHref, useNarrowViewport } from "@earendil-works/p4/v1/web";
import type { ComponentType, CSSProperties, MouseEvent, ReactNode } from "react";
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
	href,
	current,
	depth,
	disabled,
	data,
}: {
	readonly Icon: ComponentType | undefined;
	readonly name: ReactNode;
	readonly end?: ReactNode;
	readonly onChoose?: () => void;
	readonly href?: string;
	readonly current?: boolean;
	readonly depth?: number;
	readonly disabled?: boolean;
	readonly data?: Readonly<Record<`data-${string}`, string | undefined>>;
}) {
	const narrow = useNarrowViewport();
	const linkHref = useLinkHref();
	const shared = {
		className: styles.row,
		"data-narrow": narrow ? "" : undefined,
		"data-current": current === true ? "" : undefined,
		"data-iconless": Icon === undefined ? "" : undefined,
		"aria-current": current === true ? ("page" as const) : undefined,
		style: depth === undefined ? undefined : ({ "--choice-depth": depth } as CSSProperties),
		...data,
	};
	const content = (
		<>
			{Icon === undefined ? null : (
				<span className={styles.icon}>
					<Icon />
				</span>
			)}
			<span className={styles.name}>{name}</span>
			<span className={styles.end}>{end}</span>
		</>
	);
	return (
		<li className={styles.item}>
			{href === undefined ? (
				<button {...shared} disabled={disabled} onClick={onChoose} type="button">
					{content}
				</button>
			) : (
				<a
					{...shared}
					href={linkHref(href)}
					onClick={(event: MouseEvent) => {
						followLink(event, href);
						onChoose?.();
					}}
				>
					{content}
				</a>
			)}
		</li>
	);
}
