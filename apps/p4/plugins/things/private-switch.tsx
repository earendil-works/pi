// Share's Private switch (target §11, §18), for a Share holder of a workspace: rows from above stop at a private place
// (an Admin row from above still passes). Switching it on first shows who stops coming in (`leavingOnPrivate`: the
// World's answer on each row, what it would keep were the place Private) and asks, waiting for the list rather than
// saying "nobody" before it came; switching it off writes at once.

import { Button, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import type { ShareRow, WorkspaceId } from "@earendil-works/p4/v1";
import { SheetFrame, useAction, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { usePartyLabel } from "./party-label.ts";
import { leavingOnPrivate } from "./share-order.ts";
import type { ShareTicks } from "./share-ticks.ts";

/** `workspace`'s Private switch, `rows` its share list (see the file's head). */
export function PrivateSwitch({
	workspace,
	share,
	rows,
}: {
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks;
	/** The share list's rows (`undefined` while it loads). */
	readonly rows: readonly ShareRow[] | undefined;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const action = useAction();
	const [asking, setAsking] = useState(false);
	if (info?.present !== true) return null;
	return (
		<Stack gap="xSmall">
			<SelectionControlAndLabel
				control={
					<Switch.Root
						checked={info.private}
						data-things-private=""
						disabled={action.pending}
						onCheckedChange={(on) =>
							on ? setAsking(true) : action.run((ctx) => share.setPrivate({ private: false }, ctx))
						}
					>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{t("privateLabel")}
			</SelectionControlAndLabel>
			<Text className={styles.hint} render={<span />}>
				{t("privateHint")}
			</Text>
			<ActionError text={action.error} />
			{asking ? <PrivateConfirm onClose={() => setAsking(false)} rows={rows} share={share} /> : null}
		</Stack>
	);
}

/** The confirm before going Private: who stops coming in, then Make private. */
function PrivateConfirm({
	rows,
	share,
	onClose,
}: {
	readonly rows: readonly ShareRow[] | undefined;
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	const leaving = rows === undefined ? undefined : leavingOnPrivate(rows);
	return (
		<SheetFrame onClose={sheet.close} title={t("privateTitle")}>
			<Stack data-things-private-confirm="" gap="small">
				{leaving === undefined ? null : (
					<Text>{leaving.length === 0 ? t("privateNobody") : t("privateLeaving")}</Text>
				)}
				{leaving === undefined || leaving.length === 0 ? null : (
					<ul className={styles.rows}>
						{leaving.map((row) => (
							<li className={styles.row} data-things-private-leaving={row.partyKey} key={row.partyKey}>
								{label(row.party, row.name)}
							</li>
						))}
					</ul>
				)}
				<Text className={styles.hint}>{t("privateAdmins")}</Text>
				<ActionError text={action.error} />
				<Stack direction="row" gap="small">
					<Button
						data-things-private-go=""
						disabled={leaving === undefined || action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await share.setPrivate({ private: true }, ctx);
								sheet.close();
							})
						}
					>
						{t("privateGo")}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}
