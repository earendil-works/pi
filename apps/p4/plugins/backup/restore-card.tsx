// The owner's restore card (`RestoreBackup`), on a new Pi only (`isNew`): where the backup is, a folder on one of the
// Pi's machines (the settings' `LocationPicker`) or the owner's Radius account (the Pi signed in to it first: the target
// refuses otherwise, and the card says why); then whose backup, the Pis found there by the machine each ran on and the
// end of its device id (`backupsIn`: a new id is a UUIDv7, whose start is its time, the same for devices made within the
// same 65 seconds; its end is random, in an older UUIDv4 too); then
// Restore (`restore`): the server stages that Pi and restarts into it; the card waits for the page's connection to go
// and come back (`PageConnection`: the server restarted, as the restored Pi) and reloads the page into it. Nothing for
// anyone else, and nothing once the Pi is in use: a restore replaces the Pi whole.

import { Button, Card, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	ErrorLine,
	PageConnection,
	useAction,
	useMe,
	useMessages,
	useRegistry,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { LocationPicker } from "@earendil-works/p4/v1/web/sessions";
import { useEffect, useState } from "react";
import { BackupKind, type PiBackup, type TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";

/** The card, for Pi's owner; nothing for anyone else or while Pi loads. */
export function RestoreCard() {
	const me = useMe();
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const pi = info?.present === true ? info.workspace : undefined;
	if (pi === undefined || me?.kind !== "person" || !me.owner) return null;
	return <RestoreIn pi={pi} />;
}

/** What the card reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** Where the owner is in the restore: choosing where the backup is, choosing whose, or restored. */
type Step =
	| { readonly kind: "where" }
	| { readonly kind: "whose"; readonly target: TargetChoice; readonly backups: readonly PiBackup[] }
	| { readonly kind: "restored" };

/** The card for the owner of Pi `pi`, while it is new. */
function RestoreIn({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const listed = useThings(pi, { kind: BackupKind });
	const row = listed.kind === "ready" ? listed.rows[0] : undefined;
	const hold = useThing(BackupKind, pi, row === undefined ? undefined : idOf(BackupKind, row), NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const manage = held?.can.manage;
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
							{step.backups.map(({ device, name }) => (
								<Button
									data-backup-restore-device={device}
									disabled={action.pending}
									key={device}
									onClick={() => restore(step.target, device)}
								>
									{t("restoreDevice", name ?? t("restoreUnnamed"), device.slice(-8))}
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

/** The backup thing's hold reads no member: its calls are Manage's. */
const NO_READ = [] as const;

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
