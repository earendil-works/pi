// The Radius thing's machines in its Settings part, below its connection, while the Pi is connected: the sync's switch,
// This device's own agent (`device-agent-rows.tsx`) and the machines Radius lists, This device's agent's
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
import { memo, useRef, useState } from "react";
import type { Managed } from "./account-settings.tsx";
import type { AccountSwitch, Enrollment, RadiusMachineRow } from "./contract.ts";
import { DeviceAgentRows } from "./device-agent-rows.tsx";
import { EnrollmentSheet } from "./enrollment-sheet.tsx";
import { messages } from "./messages.ts";
import { ProblemNotice } from "./problem-notice.tsx";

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
	const switching = useAction(manage);
	const enrolling = useAction(manage);
	const sheet = useSheet();
	// The latest ask's code, or its refusal: an answer (a code or why not) shows only while its ask is the last (a code
	// works once: every opening asks anew), so a closed opening's late refusal never lands on a newer one.
	const [asked, setAsked] = useState<Result<Enrollment> | undefined>(undefined);
	const asking = useRef(0);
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
			</RowList>
			<ErrorLine text={switching.error} />
			<DeviceAgentRows changes={owner ? manage : undefined} device={device} />
			{listing.kind === "listed" && machines.rows.length > 0 ? (
				<RowList data={{ "data-radius-machines": listing.kind }}>
					{machines.rows.map((machine) => (
						<MachineRow key={machine.server} machine={machine} manage={owner ? manage : undefined} />
					))}
				</RowList>
			) : null}
			{listing.kind === "none" ? <RowNote>{t("listing")}</RowNote> : null}
			{listing.kind === "listed" && machines.rows.length === 0 ? <RowNote>{t("noMachines")}</RowNote> : null}
			{listing.kind === "failed" ? <ProblemNotice problem={listing.problem} /> : null}
			{owner ? (
				<RowList>
					<ActionRow
						data={{ "data-radius-enroll": "" }}
						label={t("addMachine")}
						onChoose={() => {
							sheet.open(ENROLL);
							void enroll();
						}}
					/>
				</RowList>
			) : null}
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
 * One machine Radius lists: its name over its state and where it is in Pi; `manage` adds one not in Pi (an owner's,
 * none for anyone else), never This device's agent. A change to another machine leaves this row alone.
 */
const MachineRow = memo(function MachineRow({
	machine,
	manage,
}: {
	readonly machine: RadiusMachineRow;
	readonly manage: Managed | undefined;
}) {
	const { t } = useMessages(messages);
	const { server, name, status, lastSeenAt, inPi } = machine;
	// End the action's visit when sync takes Add away, including any refusal still on its way.
	const add = inPi === "none" || inPi === "deleted" ? manage : undefined;
	const adding = useAction(add);
	const state = status === "online" ? t("online") : `${t(status)} · ${t("lastSeen", formatTime(lastSeenAt))}`;
	const where = WHERE[inPi];
	return (
		<>
			<ValueRow
				control={
					add === undefined ? undefined : (
						<Button
							data-radius-add=""
							ref={followAdd}
							hierarchy="secondary"
							pending={adding.pending}
							onClick={() => adding.run((ctx) => add.addMachine({ server }, ctx))}
						>
							{inPi === "deleted" ? t("addBack") : t("addToPi")}
						</Button>
					)
				}
				data={{ "data-radius-machine": server }}
				description={
					<span data-radius-in-pi={inPi} data-radius-status={status}>
						{state} · {t(where)}
					</span>
				}
				label={name}
			/>
			{adding.error === undefined ? null : (
				<li>
					<ErrorLine text={adding.error} />
				</li>
			)}
		</>
	);
});

/** On detach, hand focus to the next surviving Add in this account, ending with Add a machine. */
function followAdd(button: HTMLButtonElement | null) {
	if (button === null) return;
	return () => {
		if (document.activeElement !== button) return;
		const account = button.closest("[data-radius-account]");
		if (account === null) return;
		const actions = [...account.querySelectorAll<HTMLElement>("[data-radius-add], [data-radius-enroll]")];
		// A single sync can remove several buttons. Let the commit finish, and respect any intervening focus move.
		queueMicrotask(() => {
			if (button.isConnected || document.activeElement !== document.body) return;
			actions
				.slice(actions.indexOf(button) + 1)
				.find((next) => next.isConnected)
				?.focus();
		});
	};
}
