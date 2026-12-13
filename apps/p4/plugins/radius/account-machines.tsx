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
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { memo, useMemo, useRef, useState } from "react";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import type { AccountMachine } from "./contract.ts";
import { EnrollmentSheet } from "./enrollment-sheet.tsx";
import { messages } from "./messages.ts";
import { type Enrollment, RadiusMachines } from "./own.ts";
import { ProblemNotice } from "./problem-notice.tsx";
import styles from "./settings.module.css";

/** The machines: see the file's head. `owner`: the reader is an owner. */
export function AccountMachines({
	held,
	manage,
	owner,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly owner: boolean;
}) {
	const { t } = useMessages(messages);
	const sync = useWatch(manage.sync);
	const listing = useWatch(manage.machines);
	// One per act, so each says its own: the switch, and adding a machine.
	const switching = useAction(held);
	const adding = useAction(held);
	const sheet = useSheet();
	// The owner's machines at Radius: an enrollment is the owner's alone.
	const hold = useHeld(RadiusMachines, owner ? {} : undefined, NO_READ);
	const radius = hold.kind === "ready" ? hold.held : undefined;
	const enrolling = useAction(radius);
	const [enrollment, setEnrollment] = useState<Enrollment | undefined>(undefined);
	// Each ask of a code: an answer shows only while its ask is the last (a code works once: every opening asks anew).
	const asking = useRef(0);
	// Built once, so a changed listing draws only the changed rows.
	const add = useMemo(
		() =>
			owner
				? (server: AccountMachine["server"]) => adding.run((ctx) => manage.addMachine({ server }, ctx))
				: undefined,
		[owner, adding.run, manage],
	);
	if (sync === undefined || listing === undefined) return null;
	const enroll = async () => {
		if (radius === undefined) return;
		const mine = ++asking.current;
		setEnrollment(undefined);
		const asked = await enrolling.run((ctx) => radius.plain.enroll({}, ctx));
		if (asked.kind === "done" && mine === asking.current) setEnrollment(asked.value);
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
						data={{ ...PANE_OPENS, "data-radius-enroll": "" }}
						disabled={radius === undefined}
						label={t("addMachine")}
						onChoose={() => {
							sheet.open(ENROLL);
							void enroll();
						}}
					/>
				) : null}
			</RowList>
			<ErrorLine text={switching.error} />
			{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
			{listing.kind === "listed" && listing.machines.length > 0 ? (
				<RowList data={{ "data-radius-machines": listing.kind }}>
					{listing.machines.map(({ server, name, status, lastSeenAt, inPi }) => (
						<MachineRow
							inPi={inPi}
							key={server}
							lastSeenAt={lastSeenAt}
							name={name}
							onAdd={add}
							pending={adding.pending}
							server={server}
							status={status}
						/>
					))}
				</RowList>
			) : null}
			{listing.kind === "none" ? <RowNote>{t("listing")}</RowNote> : null}
			{listing.kind === "listed" && listing.machines.length === 0 ? <RowNote>{t("noMachines")}</RowNote> : null}
			{listing.kind === "failed" ? <ProblemNotice problem={listing.problem} /> : null}
			<ErrorLine text={adding.error} />
			{sheet.isOpen(ENROLL) ? (
				<EnrollmentSheet
					enrollment={enrollment}
					error={enrolling.error}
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

/** The owner's machines at Radius are called, not read. */
const NO_READ = [] as const;

/**
 * One machine Radius lists: its name over its state and where it is in Pi; `onAdd` adds one not in Pi (an owner's,
 * none for anyone else). Its fields come one by one: every listing arrives as new objects, so a row renders only when
 * its own machine changed.
 */
const MachineRow = memo(function MachineRow({
	server,
	name,
	status,
	lastSeenAt,
	inPi,
	onAdd,
	pending,
}: AccountMachine & {
	readonly onAdd: ((server: AccountMachine["server"]) => void) | undefined;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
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
					<span>{name ?? server}</span>
					<span className={styles.line} data-radius-in-pi={inPi} data-radius-status={status}>
						{state} · {where}
					</span>
				</span>
			}
		/>
	);
});
