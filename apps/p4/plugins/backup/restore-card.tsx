// The owner's restore card (`RestoreBackup`), on a new Pi only (`isNew`): where the backup is, a folder on one of the
// Pi's machines (the settings' `LocationPicker`) or the owner's Radius account (the Pi signed in to it first: the target
// refuses otherwise, and the card says why); then whose backup, the Pis found there newest first, each by the machine
// it ran on, when it last backed up (today and yesterday by the time of day) and how many sessions a restore of it
// takes (`backupsIn`): what a person tells two Pis of one machine apart by, where a device id would be a random string;
// then Restore (`restore`): the server stages that Pi and restarts into it; the card waits for the page's connection to
// go and come back (`PageConnection`: the server restarted, as the restored Pi) and reloads the page into it. Nothing
// for anyone else, and nothing once the Pi is in use: a restore replaces the Pi whole. A read the card needs that fails
// (Pi's info, the backup thing's listing or hold) says why on the card, to the owner only. A backup folder is on one of
// the Pi's machines, so where the backup is also lists the machines connected and adds one (the add sheet narrowed to the
// environments plugin's `MachineV1`): a folder on a machine skipped in the first start's Machines step needs that
// machine first, and the card says so, pointing at Add a machine while This device is the only one.

import { Button, Card, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	AddThing,
	ErrorLine,
	type Held,
	PageConnection,
	RowList,
	useAction,
	useMe,
	useMessages,
	useRegistry,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { LocationPicker } from "@earendil-works/p4/v1/web/sessions";
import { useEffect, useState } from "react";
import { type BackupId, BackupKind, type PiBackup, type TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";

/** The card, for Pi's owner; nothing for anyone else or while Pi loads, why when its read failed. */
export function RestoreCard() {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Held for an owner only: anyone else holds nothing (a hold whose `info` is never read warns).
	const hold = useWorkspace(owner ? PI_WORKSPACE : undefined, INFO);
	if (!owner) return null;
	switch (hold.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <Failed error={hold.error} />;
		case "ready": {
			const { info } = hold.held.data;
			return info.present ? <RestoreIn pi={info.workspace} /> : null;
		}
	}
}

/** The card saying why a read it needs failed (`error`). */
function Failed({ error }: { readonly error: unknown }) {
	const { t } = useMessages(messages);
	return (
		<Card data-backup-restore="">
			<Stack gap="medium">
				<Heading level={2} size={4}>
					{t("restoreTitle")}
				</Heading>
				<ErrorLine failure={error} />
			</Stack>
		</Card>
	);
}

/** What the card reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** Where the owner is in the restore: choosing where the backup is, choosing whose, or restored. */
type Step =
	| { readonly kind: "where" }
	| { readonly kind: "whose"; readonly target: TargetChoice; readonly backups: readonly PiBackup[] }
	| { readonly kind: "restored" };

/** The backup thing in Pi `pi`, once listed; why when its listing failed. */
function RestoreIn({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { kind: BackupKind });
	switch (listed.kind) {
		case "loading":
		case "denied":
			return null;
		case "failed":
			return <Failed error={listed.error} />;
		case "ready": {
			const row = listed.rows[0];
			return row === undefined ? null : <Restore pi={pi} thing={idOf(BackupKind, row)} />;
		}
	}
}

/** The card for the owner of Pi `pi`, over its backup thing `thing`, while the Pi is new; why when its hold failed. */
function Restore({ pi, thing }: { readonly pi: WorkspaceId; readonly thing: BackupId | undefined }) {
	const hold = useThing(BackupKind, pi, thing, NO_READ);
	switch (hold.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <Failed error={hold.error} />;
		case "ready":
			return <Steps held={hold.held} pi={pi} />;
	}
}

/** The restore's steps over the held backup thing `held` in Pi `pi`, while the Pi is new. */
function Steps({ pi, held }: { readonly pi: WorkspaceId; readonly held: Held<typeof BackupKind.contract> }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const action = useAction(held);
	const { run } = action;
	const [isNew, setIsNew] = useState<boolean>();
	const [step, setStep] = useState<Step>({ kind: "where" });
	// Asked once per grant: whether the Pi is new does not change while the card shows (a session made elsewhere is
	// caught by `restore`, which asks again).
	useEffect(() => {
		if (manage === undefined) return;
		void run((ctx) => manage.isNew({}, ctx)).then((asked) => {
			if (asked.kind === "done") setIsNew(asked.value);
		});
	}, [manage, run]);
	if (manage === undefined || isNew !== true) return null;
	const look = async (target: TargetChoice) => {
		const found = await action.run((ctx) => manage.backupsIn(target, ctx));
		if (found.kind === "done") setStep({ kind: "whose", target, backups: found.value });
	};
	const fromFolder = (location: Location) =>
		look({ type: "folder", settings: { machine: location.machine, path: location.folder } });
	const restore = async (target: TargetChoice, device: string) => {
		const restoring = await action.run((ctx) => manage.restore({ target, device }, ctx));
		if (restoring.kind === "done") setStep({ kind: "restored" });
	};
	return (
		<Card data-backup-restore="">
			<Stack gap="medium">
				<Heading level={2} size={4}>
					{t("restoreTitle")}
				</Heading>
				{step.kind === "restored" ? (
					<ReloadWhenBack />
				) : step.kind === "where" ? (
					<>
						<Text>{t("restoreWhy")}</Text>
						<RestoreMachines pi={pi} />
						<Stack align="start" direction="row" gap="small">
							<LocationPicker
								empty={messages.message("restoreFolder")}
								look="pill"
								onChange={fromFolder}
								value={null}
								workspace={pi}
							/>
							<Button
								data-backup-restore-radius=""
								disabled={action.pending}
								onClick={() => look({ type: "radius", settings: {} })}
							>
								{t("radius")}
							</Button>
						</Stack>
					</>
				) : step.backups.length === 0 ? (
					<>
						<Text data-backup-restore-none="">{t("restoreNone")}</Text>
						<Button onClick={() => setStep({ kind: "where" })}>{t("restoreBack")}</Button>
					</>
				) : (
					<>
						<Text>{t("restoreWhose")}</Text>
						<Stack align="start" gap="small">
							{step.backups.map(({ device, name, backedUpAt, sessions }) => (
								<Button
									data-backup-restore-device={device}
									disabled={action.pending}
									key={device}
									onClick={() => restore(step.target, device)}
								>
									{t(
										"restoreBackup",
										name ?? t("restoreUnnamed"),
										backedUpAt,
										backedUpAt === null ? 0 : daysBefore(backedUpAt),
										sessions,
									)}
								</Button>
							))}
							<Button onClick={() => setStep({ kind: "where" })}>{t("restoreBack")}</Button>
						</Stack>
					</>
				)}
				<ErrorLine text={action.error} />
			</Stack>
		</Card>
	);
}

/** How many days before today time `at` (milliseconds since the epoch) is, by calendar days in the reader's zone. */
function daysBefore(at: number): number {
	const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
	return Math.round((startOf(new Date()) - startOf(new Date(at))) / DAY_MS);
}

/** A day, in milliseconds (a day with a clock change is rounded to one). */
const DAY_MS = 86_400_000;

/** The backup thing's hold reads no member: its calls are Manage's. */
const NO_READ = [] as const;

/**
 * The machines a backup folder may be on, Pi `pi`'s connected ones, and Add a machine: a line that a folder needs its
 * machine first, another pointing at Add a machine while This device is the only one.
 */
function RestoreMachines({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const machines = useMachines(pi);
	const [adding, setAdding] = useState(false);
	return (
		<Stack gap="small">
			<Text data-backup-restore-machines-line="">
				{machines !== undefined && machines.length <= 1 ? t("restoreOnlyThisDevice") : t("restoreOnMachine")}
			</Text>
			{machines === undefined || machines.length === 0 ? null : (
				<RowList>
					{machines.map((machine) => (
						<ValueRow
							data={{ "data-backup-restore-machine": machine.machine }}
							key={machine.machine}
							label={machine.name}
							value={machine.status === "ready" ? t("restoreMachineReady") : t("restoreMachineUnavailable")}
						/>
					))}
				</RowList>
			)}
			<Stack align="start" direction="row">
				<Button data-backup-restore-add-machine="" hierarchy="secondary" onClick={() => setAdding(true)}>
					{t("restoreAddMachine")}
				</Button>
			</Stack>
			{adding ? (
				<AddThing
					kind={MachineV1}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
		</Stack>
	);
}

/**
 * "Restoring" until the server is back as the restored Pi: once the page's connection has dropped (the server
 * restarting) and is connected again, the page reloads into the restored Pi.
 */
function ReloadWhenBack() {
	const { t } = useMessages(messages);
	const connection = useRegistry(PageConnection);
	const [dropped, setDropped] = useState(false);
	useEffect(() => {
		if (connection !== "connected") setDropped(true);
		else if (dropped) window.location.reload();
	}, [connection, dropped]);
	return <Text data-backup-restored="">{t("restoreDone")}</Text>;
}
