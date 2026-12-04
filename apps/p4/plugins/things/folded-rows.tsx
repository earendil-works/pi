// A list's rows as the components show them: the shown ones, then the hidden ones folded under "Hidden" (only a holder
// of the hiding tick gets those), "More" while a paged list's rows follow, a failed list's reason, and an empty text
// when it has none. A whole list comes by key: the component names its order (`order`, by name: `compareNames`).

import { Button, Collapsible, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { ChevronRightIcon, useAction, useMessages, type WholeHold } from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo } from "react";
import { ActionError } from "./action-error.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** A paged list's window: whether more rows follow, and how to load them. */
export type MoreRows = { readonly moreAfter: boolean; more(context: Context): Promise<null> };

/**
 * `hold`'s rows drawn by `render` in `order` (none: as they come, a paged list's, whose window `more` is), the hidden
 * ones (`hidden`) folded; `marker` names the list for the tests.
 */
export function FoldedRows<R>({
	hold,
	order,
	more,
	hidden,
	render,
	empty,
	marker,
}: {
	readonly hold: WholeHold<R>;
	readonly order?: (a: R, b: R) => number;
	readonly more?: MoreRows;
	readonly hidden: (row: R) => boolean;
	readonly render: (row: R) => ReactNode;
	readonly empty: string | undefined;
	readonly marker: string;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	const rows = hold.kind === "ready" ? hold.rows : undefined;
	// Sorted again only when the rows change (a whole list's array is a new one per change).
	const sorted = useMemo(
		() => (rows === undefined || order === undefined ? rows : [...rows].sort(order)),
		[rows, order],
	);
	if (hold.kind === "failed") return <ActionError failure={hold.error} />;
	if (hold.kind !== "ready" || sorted === undefined) return null;
	if (sorted.length === 0) return empty === undefined ? null : <p className={styles.faded}>{empty}</p>;
	const folded = sorted.filter(hidden);
	return (
		<Stack align="stretch" data-things-rows={marker} gap="xSmall">
			<ul className={styles.rows}>{sorted.filter((row) => !hidden(row)).map(render)}</ul>
			{folded.length === 0 ? null : (
				<Collapsible.Root>
					<Collapsible.Trigger className={styles.fold} data-things-hidden-fold={marker}>
						<ChevronRightIcon />
						{t("hidden")}
					</Collapsible.Trigger>
					<Collapsible.Panel>
						<ul className={styles.rows}>{folded.map(render)}</ul>
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
			{more?.moreAfter === true ? (
				<Button
					data-things-more={marker}
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => more.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
			<ActionError text={action.error} />
		</Stack>
	);
}
