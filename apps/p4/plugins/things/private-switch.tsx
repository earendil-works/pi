// Share's Private switch (target §11, §18): a switch row with what it means under it, for a Share holder of a
// workspace: rows from above stop at a private place (an Admin row from above still passes). Switching it on first
// shows who stops coming in (`PrivatePreview`, held while the question asks: the World's walk with rows from above
// stopping there, live) and asks, waiting for that list rather than saying "nobody" before it came (refused or failed:
// why, in its stead); switching it off writes at once.

import type { PrivateLeaving, WorkspaceId } from "@earendil-works/p4/v1";
import { ConfirmSheet, RowNote, useAction, useMessages, useWorkspace, ValueRow } from "@earendil-works/p4/v1/web";
import { usePrivatePreview } from "@earendil-works/p4/v1/web/kit";
import { useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel, usePartyMark } from "./party-label.ts";
import { RowList, SwitchRow } from "./rows.tsx";
import type { ShareTicks } from "./share-ticks.ts";
import { INFO } from "./workspace-info.ts";

/** `workspace`'s Private switch (see the file's head). */
export function PrivateSwitch({ workspace, share }: { readonly workspace: WorkspaceId; readonly share: ShareTicks }) {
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
					disabled={action.pending}
					label={t("privateLabel")}
					onChange={(on) =>
						on ? setAsking(true) : action.run((ctx) => share.setPrivate({ private: false }, ctx))
					}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			{asking ? <PrivateAsk onClose={() => setAsking(false)} share={share} workspace={workspace} /> : null}
		</>
	);
}

/** The question before going Private once who stops coming in is known (`PrivatePreview`); why, if it can't be. */
function PrivateAsk({
	workspace,
	share,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const preview = usePrivatePreview(workspace);
	if (preview.kind === "failed") return <ErrorLine text={preview.error} />;
	if (preview.kind === "unavailable") return <ErrorLine text={preview.why} />;
	return preview.kind === "ready" ? <PrivateConfirm leaving={preview.rows} onClose={onClose} share={share} /> : null;
}

/** The question before going Private: who stops coming in (`leaving`), then Make private. */
function PrivateConfirm({
	leaving,
	share,
	onClose,
}: {
	readonly leaving: readonly PrivateLeaving[];
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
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
function PartyLeaving({ row, name }: { readonly row: PrivateLeaving; readonly name: string }) {
	return (
		<ValueRow
			data={{ "data-things-private-leaving": row.partyKey }}
			Icon={usePartyMark(row.party, name)}
			label={name}
		/>
	);
}
