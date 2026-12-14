// The Radius thing's machines, below its connection in its Settings part while the Pi is connected, as rows: the switch
// "Add my Radius machines to Pi" (an owner's to turn; anyone else reads it), saying that each machine shows in Pi by
// itself and that one deleted in Pi stays out until added back; for an owner "Add a machine" (`enrollment-sheet.tsx`);
// then the owner's machines Radius lists, each its name over its state (online, or offline and when last seen) and
// where it is in Pi (in Pi, deleted in Pi, not in Pi yet), an owner offered "Add it back" for one deleted in Pi and
// "Add to Pi" for one not in Pi yet. Each opening of "Add a machine" asks for a fresh code (a code works once). One
// column on a phone and a desktop alike.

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
import type { Enrollment, RadiusMachineRow } from "./contract.ts";
import { EnrollmentSheet } from "./enrollment-sheet.tsx";
import { messages } from "./messages.ts";
import { ProblemNotice } from "./problem-notice.tsx";
import styles from "./settings.module.css";

/** The machines: see the file's head. `owner`: the reader is an owner. */
export function AccountMachines({ manage, owner }: { readonly manage: Managed; readonly owner: boolean }) {
	const { t } = useMessages(messages);
	const sync = useWatch(manage.sync);
	const listing = useWatch(manage.listing);
	const machines = useWatch(manage.machines);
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
	if (sync === undefined || listing === undefined || machines === undefined) return null;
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
					onChange={owner ? (on) => switching.run((ctx) => manage.setSync({ on }, ctx)) : undefined}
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

/** The enrollment sheet. */
const ENROLL = "enroll";

/**
 * One machine Radius lists: its name over its state and where it is in Pi; `onAdd` adds one not in Pi (an owner's,
 * none for anyone else). The list keeps an unchanged machine's row, so a row renders only when its own machine changed.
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
	const where = inPi === "made" ? t("inPi") : inPi === "deleted" ? t("deletedByHand") : t("notInPi");
	return (
		<ValueRow
			control={
				onAdd === undefined || inPi === "made" ? undefined : (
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
						{state} · {where}
					</span>
				</span>
			}
		/>
	);
});
