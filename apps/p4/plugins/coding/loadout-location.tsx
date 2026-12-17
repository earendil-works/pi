// The main conversation's location in the session's Settings pane.

import type { SessionId } from "@earendil-works/p4/v1";
import type { Location } from "@earendil-works/p4/v1/harness";
import { messages as sessionMessages } from "@earendil-works/p4/v1/sessions";
import { ErrorLine, FolderIcon, RowList, RowNote, useAction, useMessages, ValueRow } from "@earendil-works/p4/v1/web";
import {
	LocationPicker,
	useConversationLocation,
	useSessionAgent,
	useSessionPreset,
} from "@earendil-works/p4/v1/web/sessions";
import { useMemo } from "react";
import { LoadoutHeader } from "./loadout-header.tsx";
import { messages } from "./messages.ts";

/** Opens the session's current location. Session defaults only supply the picker's preset. */
export function LocationSettingsRow({ session, onOpen }: { readonly session: SessionId; readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	const { t: sessions } = useMessages(sessionMessages);
	const where = useConversationLocation(session, undefined);
	return (
		<ValueRow
			data={{ "data-loadout-location": "" }}
			Icon={FolderIcon}
			label={sessions("choiceLocation")}
			onChoose={onOpen}
			value={
				where.kind !== "ready" ? undefined : where.chosen === null ? (
					t("loadoutNoLocation")
				) : (
					<LocationPicker look="summary" value={where.chosen} workspace={session} />
				)
			}
		/>
	);
}

/** Shows the existing folder chooser, writing to this session's main conversation with its Configure tick. */
export function LocationSettingsScreen({
	session,
	onBack,
	backLabel,
}: {
	readonly session: SessionId;
	readonly onBack: () => void;
	readonly backLabel: string;
}) {
	const { t } = useMessages(messages);
	const { t: sessions } = useMessages(sessionMessages);
	const where = useConversationLocation(session, undefined);
	return (
		<>
			<LoadoutHeader
				Icon={FolderIcon}
				backLabel={backLabel}
				onBack={onBack}
				subtitle={t("loadoutLocationNote")}
				title={sessions("choiceLocation")}
			/>
			{where.kind === "failed" ? <ErrorLine text={where.error} /> : null}
			{where.kind === "loading" ? <RowNote>{t("loading")}</RowNote> : null}
			{where.kind === "unavailable" ? <RowNote>{t("notAvailable")}</RowNote> : null}
			{where.kind === "ready" ? <LocationControl key={where.key} session={session} where={where} /> : null}
		</>
	);
}

const NO_READ = [] as const;

/** The current folder's full path and a chooser for readers with Configure. */
function LocationControl({
	session,
	where,
}: {
	readonly session: SessionId;
	readonly where: Extract<ReturnType<typeof useConversationLocation>, { kind: "ready" }>;
}) {
	const { t: sessions } = useMessages(sessionMessages);
	const agent = useSessionAgent(session, NO_READ);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const { overlap, error } = useAction(configure);
	const conversation = where.key;
	const move = useMemo(
		() =>
			configure === undefined
				? undefined
				: (location: Location) => overlap((ctx) => configure.moveLocation({ conversation, location }, ctx)),
		[configure, conversation, overlap],
	);
	const preset = useSessionPreset(session, move);
	return (
		<>
			<RowList>
				<ValueRow
					control={
						<LocationPicker
							empty={messages.message("loadoutNoLocation")}
							look="row"
							onChange={move}
							preset={preset}
							value={where.chosen}
							workspace={session}
						/>
					}
					data={{ "data-loadout-location-picker": "" }}
					Icon={FolderIcon}
					label={sessions("folderRow")}
				/>
			</RowList>
			{where.chosen === null ? null : (
				<RowNote data={{ "data-loadout-location-path": "" }}>
					<bdi dir="ltr">{where.chosen.folder}</bdi>
				</RowNote>
			)}
			<ErrorLine text={error} />
		</>
	);
}
