// The Radius thing's machines in its Settings part, below its connection, while the Pi is connected: the sync's switch,
// Add a machine, This device's own agent (`device-agent-rows.tsx`) and the machines Radius lists, This device's agent's
// row among them saying so. Its switches and actions are an owner's; anyone else reads them. A machine deleted in Pi
// stays out until added back.
// Each opening of "Add a machine" asks for a fresh code: a code works once. One column on a phone and a desktop alike.

import { Button } from "@earendil-works/elanor-react";
import { formatTime } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ErrorLine,
	type Result,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useMessages,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo, useRef, useState } from "react";
import type { Managed } from "./account-settings.tsx";
import type { AccountSwitch, Enrollment, RadiusMachineRow } from "./contract.ts";
import { DeviceAgentRows } from "./device-agent-rows.tsx";
import { EnrollmentSheet } from "./enrollment-sheet.tsx";
import { messages } from "./messages.ts";
import { ProblemNotice } from "./problem-notice.tsx";
import styles from "./settings.module.css";

/**
 * The machines: see the file's head. `owner`: the reader is an owner; `fixed`: whether a lock from the config files
 * fixes a switch (then read only).
 */
export function AccountMachines({
	manage,
	owner,
	fixed,
}: {
	readonly manage: Managed;
	readonly owner: boolean;
	readonly fixed: (field: AccountSwitch) => boolean;
}) {
	const { t } = useMessages(messages);
	const sync = useWatch(manage.sync);
	const listing = useWatch(manage.listing);
	const machines = useWatch(manage.machines);
	const device = useWatch(manage.device);
	// One per act, so each says its own: the switch, adding a machine to Pi, and enrolling one at Radius.
	const switching = useAction(manage);
	const adding = useAction(manage);
	const enrolling = useAction(manage);
	const sheet = useSheet();
	// The latest ask's code, or its refusal: an answer (a code or why not) shows only while its ask is the last (a code
	// works once: every opening asks anew), so a closed opening's late refusal never lands on a newer one.
	const [asked, setAsked] = useState<Result<Enrollment> | undefined>(undefined);
	const asking = useRef(0);
	// Built once, so a changed listing draws only the changed rows.
	const add = useMemo(
		() =>
			owner
				? (server: RadiusMachineRow["server"]) => adding.run((ctx) => manage.addMachine({ server }, ctx))
				: undefined,
		[owner, adding.run, manage],
	);
	if (sync === undefined || listing === undefined || machines === undefined || device === undefined) return null;
	const enroll = async () => {
		const mine = ++asking.current;
		setAsked(undefined);
		// Each opening asks anew, an earlier one's ask still out or not (`overlap`): the last opening's answer shows.
		const answer = await enrolling.overlap((ctx) => manage.enroll({}, ctx));
		if (mine === asking.current) setAsked(answer);
	};
	return (
		<>
			<RowHeading>{t("machines")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={sync}
					data={{ "data-radius-sync": "" }}
					description={t("syncHint")}
					disabled={switching.pending}
					label={t("syncSwitch")}
					onChange={
						owner && !fixed("sync") ? (on) => switching.run((ctx) => manage.setSync({ on }, ctx)) : undefined
					}
				/>
				{owner ? (
					<ActionRow
						data={{ "data-radius-enroll": "" }}
						label={t("addMachine")}
						onChoose={() => {
							sheet.open(ENROLL);
							void enroll();
						}}
					/>
				) : null}
			</RowList>
			<ErrorLine text={switching.error} />
			<DeviceAgentRows changes={owner ? manage : undefined} device={device} />
			{listing.kind === "listed" && machines.rows.length > 0 ? (
				<RowList data={{ "data-radius-machines": listing.kind }}>
					{machines.rows.map((machine) => (
						<MachineRow key={machine.server} machine={machine} onAdd={add} pending={adding.pending} />
					))}
				</RowList>
			) : null}
			{listing.kind === "none" ? <RowNote>{t("listing")}</RowNote> : null}
			{listing.kind === "listed" && machines.rows.length === 0 ? <RowNote>{t("noMachines")}</RowNote> : null}
			{listing.kind === "failed" ? <ProblemNotice problem={listing.problem} /> : null}
			<ErrorLine text={adding.error} />
			{sheet.isOpen(ENROLL) ? (
				<EnrollmentSheet
					enrollment={asked?.kind === "done" ? asked.value : undefined}
					error={asked?.kind === "failed" ? asked.error : undefined}
					onClose={sheet.close}
					onNewCode={enroll}
					pending={enrolling.pending}
				/>
			) : null}
		</>
	);
}

/** What a row says of where its machine is in Pi, by `inPi`. */
const WHERE = {
	made: "inPi",
	deleted: "deletedByHand",
	none: "notInPi",
	thisDevice: "thisDevice",
} as const satisfies Record<RadiusMachineRow["inPi"], string>;

/** The enrollment sheet. */
const ENROLL = "enroll";

/**
 * One machine Radius lists: its name over its state and where it is in Pi; `onAdd` adds one not in Pi (an owner's,
 * none for anyone else), never This device's agent. The list keeps an unchanged machine's row, so a row renders only
 * when its own machine changed.
 */
const MachineRow = memo(function MachineRow({
	machine,
	onAdd,
	pending,
}: {
	readonly machine: RadiusMachineRow;
	readonly onAdd: ((server: RadiusMachineRow["server"]) => void) | undefined;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const { server, name, status, lastSeenAt, inPi } = machine;
	const state = status === "online" ? t("online") : `${t(status)} · ${t("lastSeen", formatTime(lastSeenAt))}`;
	const where = WHERE[inPi];
	return (
		<ValueRow
			control={
				onAdd === undefined || inPi === "made" || inPi === "thisDevice" ? undefined : (
					<Button data-radius-add="" disabled={pending} hierarchy="secondary" onClick={() => onAdd(server)}>
						{inPi === "deleted" ? t("addBack") : t("addToPi")}
					</Button>
				)
			}
			data={{ "data-radius-machine": server }}
			label={
				<span className={styles.lines}>
					<span>{name}</span>
					<span className={styles.line} data-radius-in-pi={inPi} data-radius-status={status}>
						{state} · {t(where)}
					</span>
				</span>
			}
		/>
	);
});
