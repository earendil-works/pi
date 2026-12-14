// Share's Private switch (target §11, §18): a switch row with what it means under it, for a Share holder of a
// workspace: rows from above stop at a private place (an Admin row from above still passes). Switching it on first
// shows who stops coming in (`leavingOnPrivate`: the World's answer on each row, what it would keep were the place
// Private) and asks, waiting for the list rather than saying "nobody" before it came: without the list (loading, or
// refused: Share says why) it can't be switched on; switching it off writes at once.

import type { ShareRow, WorkspaceId } from "@earendil-works/p4/v1";
import { ConfirmSheet, RowNote, useAction, useMessages, useWorkspace, ValueRow } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel, usePartyMark } from "./party-label.ts";
import { RowList, SwitchRow } from "./rows.tsx";
import { leavingOnPrivate } from "./share-order.ts";
import type { ShareTicks } from "./share-ticks.ts";
import { INFO } from "./workspace-info.ts";

/** `workspace`'s Private switch, `rows` its share list (see the file's head). */
export function PrivateSwitch({
	workspace,
	share,
	rows,
}: {
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks;
	/** The share list's rows (`undefined` while it loads or once it was refused). */
	readonly rows: readonly ShareRow[] | undefined;
}) {
	const { t } = useMessages(page);
	// The place's own hold, the one its Settings face holds: that face draws its loading, refusal and failure.
	const held = useWorkspace(workspace, INFO);
	const action = useAction(share);
	const [asking, setAsking] = useState(false);
	if (held.kind !== "ready") return null;
	const { info } = held.held.data;
	// Pi has nothing above it to keep out.
	if (!info.present || info.parent === null) return null;
	return (
		<>
			<RowList>
				<SwitchRow
					checked={info.private}
					data={{ "data-things-private": "" }}
					description={t("privateHint")}
					disabled={action.pending || (!info.private && rows === undefined)}
					label={t("privateLabel")}
					onChange={(on) =>
						on ? setAsking(true) : action.run((ctx) => share.setPrivate({ private: false }, ctx))
					}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			{asking && rows !== undefined ? (
				<PrivateConfirm onClose={() => setAsking(false)} rows={rows} share={share} />
			) : null}
		</>
	);
}

/** The question before going Private: who stops coming in, then Make private. */
function PrivateConfirm({
	rows,
	share,
	onClose,
}: {
	readonly rows: readonly ShareRow[];
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const leaving = leavingOnPrivate(rows);
	return (
		<ConfirmSheet
			act={t("privateGo")}
			danger={false}
			data={{ "data-things-private-confirm": "" }}
			onClose={onClose}
			onConfirm={(ctx) => share.setPrivate({ private: true }, ctx)}
			text={leaving.length === 0 ? t("privateNobody") : t("privateLeaving")}
			title={t("privateTitle")}
		>
			{leaving.length === 0 ? null : (
				<RowList>
					{leaving.map((row) => (
						<PartyLeaving key={row.partyKey} name={label(row.party, row.name)} row={row} />
					))}
				</RowList>
			)}
			<RowNote>{t("privateAdmins")}</RowNote>
		</ConfirmSheet>
	);
}

/** One who stops coming in: their mark and name. */
function PartyLeaving({ row, name }: { readonly row: ShareRow; readonly name: string }) {
	return (
		<ValueRow
			data={{ "data-things-private-leaving": row.partyKey }}
			Icon={usePartyMark(row.party, name)}
			label={name}
		/>
	);
}
