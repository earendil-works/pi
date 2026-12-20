// The Radius machine's Settings face: its status line under its name and its Settings part for Edit.
// The status line is plain: anyone let in reads it; a person below Editor sees none of the part. "Remove from Radius"
// is never shown where the part is read only.
// One column, desktop and phone alike.

import { CopyButton, InlineCode, Text } from "@earendil-works/elanor-react";
import { type Context, formatTime } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ConfirmSheet,
	ErrorLine,
	type PlainAccess,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useHeld,
	useMe,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { MachineSettingsExtras } from "@earendil-works/p4/v1/web/environments";
import { useState } from "react";
import type { Listing, RadiusMachine, RadiusMachineRow } from "./contract.ts";
import { messages } from "./messages.ts";
import { RadiusMachines } from "./own.ts";
import { ProblemNotice } from "./problem-notice.tsx";

/** What the status line and the Settings part read of the machine: its status, plain. */
export const MACHINE_READ = ["status"] as const;

/** The status line: see the file's head. */
export function RadiusMachineStatus({ held }: ThingSettingsProps<typeof RadiusMachine, typeof MACHINE_READ>) {
	const { t } = useMessages(messages);
	const { status } = held.data;
	return <Text data-radius-machine-status={status}>{status === "ready" ? t("ready") : t("unavailable")}</Text>;
}

/** The Settings part: see the file's head. */
export function RadiusMachineSettings({
	workspace,
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof RadiusMachine, typeof MACHINE_READ>) {
	const { t } = useMessages(messages);
	const edit = held.can.edit;
	const machine = useWatch(edit?.machine);
	const problem = useWatch(edit?.problem);
	const { status } = held.data;
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const extras = <MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />;
	if (edit === undefined || machine === undefined) return extras;
	return (
		<>
			<div data-radius-settings="">
				{status !== "ready" && problem !== null && problem !== undefined ? (
					<ProblemNotice problem={problem} />
				) : null}
				<RowHeading>{t("machine")}</RowHeading>
				<RowList>
					<ValueRow
						label={t("machineId")}
						description={
							<InlineCode data-radius-server="" variant="plain">
								{machine.server}
							</InlineCode>
						}
						control={
							<CopyButton aria-label={t("copyMachineId")} copiedLabel={t("copied")} value={machine.server} />
						}
					/>
				</RowList>
				{owner ? <AtRadius readOnly={readOnly} server={machine.server} /> : null}
			</div>
			{extras}
		</>
	);
}

/** For an owner: the machine's state at Radius now, live, and Remove from Radius unless `readOnly`. */
function AtRadius({ server, readOnly }: { readonly server: string; readonly readOnly: boolean }) {
	const hold = useHeld(RadiusMachines, {}, MACHINES);
	switch (hold.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return (
				<Listed
					key={server}
					listing={hold.held.data.listing}
					machines={hold.held.data.machines.rows}
					readOnly={readOnly}
					remove={hold.held.plain.remove}
					server={server}
				/>
			);
	}
}

/** What the part reads of the owner's machines at Radius: the sync's listing, its state and its rows. */
const MACHINES = ["listing", "machines"] as const;

/**
 * Machine `server` in the owner's machines Radius last listed (`machines`, the listing standing as `listing` says): its
 * state there, or that Radius lists it no more; why the listing failed, when it did; and Remove from Radius (`remove`)
 * unless `readOnly` or no longer listed.
 */
function Listed({
	server,
	listing,
	machines,
	readOnly,
	remove,
}: {
	readonly server: string;
	readonly listing: Listing;
	readonly machines: readonly RadiusMachineRow[];
	readonly readOnly: boolean;
	readonly remove: PlainAccess<typeof RadiusMachines>["remove"];
}) {
	const { t } = useMessages(messages);
	const [removed, setRemoved] = useState(false);
	const listed = listing.kind === "listed" ? (machines.find((one) => one.server === server) ?? "gone") : undefined;
	return (
		<>
			{listing.kind === "failed" ? <ProblemNotice problem={listing.problem} /> : null}
			{listed === undefined ? null : (
				<RowList>
					<ValueRow
						label={t("atRadius")}
						description={
							listed === "gone" || listed.status === "online"
								? undefined
								: t("lastSeen", formatTime(listed.lastSeenAt))
						}
						value={
							<span data-radius-at={listed === "gone" ? "gone" : listed.status}>
								{listed === "gone" ? t("gone") : t(listed.status)}
							</span>
						}
					/>
				</RowList>
			)}
			{readOnly || listed === "gone" ? null : (
				<RemoveMachine
					name={listed?.name}
					onRemove={async (ctx) => {
						await remove({ server }, ctx);
						setRemoved(true);
					}}
				/>
			)}
			{removed ? <RowNote data={{ "data-radius-removed": "" }}>{t("removed")}</RowNote> : null}
		</>
	);
}

/** When the action goes away, dismiss its question too, even if the machine is listed again later. */
function RemoveMachine({
	name,
	onRemove,
}: {
	readonly name: string | undefined;
	readonly onRemove: (ctx: Context) => Promise<void>;
}) {
	const { t } = useMessages(messages);
	const [confirming, setConfirming] = useState(false);
	return (
		<>
			<RowList>
				<ActionRow
					danger
					data={{ "data-radius-remove": "" }}
					label={t("remove")}
					onChoose={() => setConfirming(true)}
				/>
			</RowList>
			{confirming ? (
				<ConfirmSheet
					act={t("removeConfirm")}
					data={{ "data-radius-remove-confirm": "" }}
					onClose={() => setConfirming(false)}
					onConfirm={onRemove}
					text={t("removeHint")}
					title={name ? t("removeNamed", name) : t("removeTitle")}
				/>
			) : null}
		</>
	);
}
