// A list's rows as the components show them: the shown ones, then the hidden ones folded under "Hidden" (only a holder
// of the hiding tick gets those), "More" while rows follow, a failed list's reason, and an empty text when it has none.

import { Button, Collapsible, Stack } from "@earendil-works/elanor-react";
import { ChevronRightIcon, type ListHold, useAction, useMessages } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { ActionError } from "./action-error.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** `hold`'s rows drawn by `render`, the hidden ones (`hidden`) folded; `marker` names the list for the tests. */
export function FoldedRows<R>({
	hold,
	hidden,
	render,
	empty,
	marker,
}: {
	readonly hold: ListHold<R>;
	readonly hidden: (row: R) => boolean;
	readonly render: (row: R) => ReactNode;
	readonly empty: string | undefined;
	readonly marker: string;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	if (hold.kind === "failed") return <ActionError error={{ failure: hold.error }} />;
	if (hold.kind !== "ready") return null;
	if (hold.rows.length === 0) return empty === undefined ? null : <p className={styles.faded}>{empty}</p>;
	const folded = hold.rows.filter(hidden);
	return (
		<Stack align="stretch" data-things-rows={marker} gap="xSmall">
			<ul className={styles.rows}>{hold.rows.filter((row) => !hidden(row)).map(render)}</ul>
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
			{hold.moreAfter ? (
				<Button
					data-things-more={marker}
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => hold.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
			<ActionError error={action.error} />
		</Stack>
	);
}
