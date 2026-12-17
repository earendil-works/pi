// What a Radius sign-in gives beside the models (`RadiusRows`), under the act: right after connecting ("Also with
// Radius", what it is for, each thing to turn on) and on the returning Home ("Radius", whom the Pi is signed in as, the
// organization alone where Radius names nobody, and each thing's state). Every row is real: opening this Pi from anywhere is the Radius thing's remote access (`setRemote`);
// backups of this Pi are the backup thing's, going to Radius (`setTarget` with the Radius target, then `setEnabled`);
// machines are This device and the owner's machines at Radius, the row opening the Radius thing's settings.

import { Button } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { RadiusAccount, RadiusModels } from "@earendil-works/p4/v1/radius";
import {
	ChevronRightIcon,
	CloudIcon,
	ComputerIcon,
	ErrorLine,
	PublicIcon,
	useAction,
	useLinks,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import { messages } from "./messages.ts";
import { Mark } from "./provider-mark.tsx";
import styles from "./radius-rows.module.css";
import rows from "./value-rows.module.css";

/** Where the rows show: right after connecting, or on the returning Home. */
export type RadiusRowsPlace = "connected" | "back";

/** What the rows read of the Radius thing. */
const RADIUS = ["account", "remote", "machines"] as const;

/** What the rows read of the backup thing. */
const BACKUP = ["enabled", "target"] as const;

/** The rows (see the file's head); nothing while the Pi is not signed in to Radius. */
export function RadiusRows({ pi, place }: { readonly pi: WorkspaceId; readonly place: RadiusRowsPlace }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const listed = useThings(pi, { from: "here" });
	const listedRows = listed.kind === "ready" ? listed.rows : undefined;
	const radiusId = listedRows?.map((row) => idOf(RadiusAccount, row)).find(Boolean);
	const backupId = listedRows?.map((row) => idOf(BackupKind, row)).find(Boolean);
	const radius = useThing(RadiusAccount, pi, radiusId, RADIUS);
	const backup = useThing(BackupKind, pi, backupId, BACKUP);
	const radiusHeld = radius.kind === "ready" ? radius.held : undefined;
	const backupHeld = backup.kind === "ready" ? backup.held : undefined;
	const remoteAction = useAction(radiusHeld);
	const backupAction = useAction(backupHeld);
	// Read before anything returns early: a member read is used on every path.
	const backupOn =
		backupHeld !== undefined && [backupHeld.data.enabled, backupHeld.data.target?.type === "radius"].every(Boolean);
	const remoteOn = radiusHeld?.data.remote === true;
	const fromRadius = radiusHeld?.data.machines.rows.filter((machine) => machine.inPi !== "made").length ?? 0;
	if (radiusHeld === undefined || radiusId === undefined) return null;
	const account = radiusHeld.data.account;
	if (account.status !== "signedIn") return null;
	const setRemote = radiusHeld.can.manage?.setRemote;
	const manageBackup = backupHeld?.can.manage;
	return (
		<section aria-labelledby="home-radius-label" className={styles.group} data-home-radius={place}>
			<div className={styles.head}>
				<span aria-hidden="true" className={styles.mark}>
					<Mark kind={RadiusModels.name} name={t("radius")} />
				</span>
				<h3 className={styles.label} id="home-radius-label">
					{place === "back" ? t("radius") : t("alsoWithRadius")}
				</h3>
				{place === "back" ? (
					<span className={styles.account}>
						{account.user === null
							? account.organization
							: t("radiusAccount", account.user, account.organization)}
					</span>
				) : null}
			</div>
			{place === "connected" ? <p className={styles.why}>{t("radiusWhy")}</p> : null}
			<div className={rows.rows}>
				<Row
					Icon={PublicIcon}
					end={
						remoteOn ? (
							<span className={rows.value}>{t("on")}</span>
						) : setRemote === undefined ? null : (
							<TurnOn
								onPress={() => void remoteAction.run((ctx) => setRemote({ on: true }, ctx))}
								pending={remoteAction.pending}
							/>
						)
					}
					title={t("openAnywhere")}
				/>
				<Row
					Icon={CloudIcon}
					end={
						backupOn ? (
							<span className={rows.value}>{t("on")}</span>
						) : manageBackup === undefined ? null : (
							<TurnOn
								onPress={() =>
									void backupAction.run(async (ctx) => {
										if (backupHeld?.data.target?.type !== "radius")
											await manageBackup.setTarget({ type: "radius", settings: {} }, ctx);
										await manageBackup.setEnabled(true, ctx);
									})
								}
								pending={backupAction.pending}
							/>
						)
					}
					title={t("backupsOfPi")}
				/>
				<button
					className={rows.row}
					onClick={() => links.open({ kind: "thing", workspace: pi, thing: radiusId }, SETTINGS)}
					type="button"
				>
					<ComputerIcon />
					<span className={rows.key}>{t("machines")}</span>
					<span className={rows.value}>{t("fromRadius", fromRadius)}</span>
					<ChevronRightIcon />
				</button>
			</div>
			<ErrorLine text={remoteAction.error ?? backupAction.error} />
		</section>
	);
}

const SETTINGS = { kind: "settings" } as const;

/** A row: its icon, its title, its end (a Turn on, a state). */
function Row({ Icon, title, end }: { readonly Icon: ComponentType; readonly title: string; readonly end: ReactNode }) {
	return (
		<div className={rows.row}>
			<Icon />
			<span className={rows.key}>{title}</span>
			{end}
		</div>
	);
}

/** Turn on: a compact secondary button at a row's end. */
function TurnOn({ onPress, pending }: { readonly onPress: () => void; readonly pending: boolean }) {
	const { t } = useMessages(messages);
	return (
		<Button className={styles.turnOn} density="compact" hierarchy="secondary" onClick={onPress} pending={pending}>
			{t("turnOn")}
		</Button>
	);
}
