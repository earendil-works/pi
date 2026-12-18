// What a Radius sign-in gives beside the models (`RadiusRows`), under the act: right after connecting ("Also with
// Radius", what it is for, each thing to turn on) and on the returning Home ("Radius", whom the Pi is signed in as, the
// organization alone where Radius names nobody, and each thing's state). Every row is real: opening this Pi from anywhere is the Radius thing's remote access (`setRemote`);
// backups of this Pi are the backup thing's, on while it is on and goes to Radius, else coming soon (backups can't be
// turned on yet);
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
import { type ComponentType, type ReactNode, useId } from "react";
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
	const machinesId = useId();
	const listed = useThings(pi, { from: "here" });
	const listedRows = listed.kind === "ready" ? listed.rows : undefined;
	const radiusId = listedRows?.map((row) => idOf(RadiusAccount, row)).find(Boolean);
	const backupId = listedRows?.map((row) => idOf(BackupKind, row)).find(Boolean);
	const radius = useThing(RadiusAccount, pi, radiusId, RADIUS);
	const backup = useThing(BackupKind, pi, backupId, BACKUP);
	const radiusHeld = radius.kind === "ready" ? radius.held : undefined;
	const backupHeld = backup.kind === "ready" ? backup.held : undefined;
	const remoteAction = useAction(radiusHeld);
	// Read before anything returns early: a member read is used on every path.
	const backupOn =
		backupHeld !== undefined && [backupHeld.data.enabled, backupHeld.data.target?.type === "radius"].every(Boolean);
	const remoteOn = radiusHeld?.data.remote === true;
	// Machines at Radius not in Pi yet: This device's own agent is in Pi as This device.
	const fromRadius =
		radiusHeld?.data.machines.rows.filter((machine) => machine.inPi === "none" || machine.inPi === "deleted")
			.length ?? 0;
	if (radiusHeld === undefined || radiusId === undefined) return null;
	const account = radiusHeld.data.account;
	if (account.status !== "signedIn") return null;
	const setRemote = radiusHeld.can.manage?.setRemote;
	return (
		<section aria-labelledby="home-radius-label" className={styles.group} data-home-radius={place}>
			<div className={styles.head}>
				<span aria-hidden="true" className={styles.mark}>
					<Mark kind={RadiusModels.name} name={t("radius")} />
				</span>
				<h3 className={styles.label} id="home-radius-label">
					{place === "back" ? t("radius") : t("alsoWithRadius")}
				</h3>
			</div>
			<p className={styles.why}>
				{place === "connected"
					? t("radiusWhy")
					: account.user === null
						? account.organization
						: t("radiusAccount", account.user, account.organization)}
			</p>
			<div className={rows.rows}>
				<Row
					Icon={PublicIcon}
					end={
						remoteOn || setRemote === undefined ? (
							<span className={rows.value}>{remoteOn ? t("on") : t("off")}</span>
						) : (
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
					end={<span className={rows.value}>{backupOn ? t("on") : t("comingSoon")}</span>}
					title={t("backupsOfPi")}
				/>
				<button
					aria-describedby={machinesId}
					aria-label={t("machines")}
					className={rows.row}
					onClick={() => links.open({ kind: "thing", workspace: pi, thing: radiusId }, SETTINGS)}
					type="button"
				>
					<span aria-hidden="true" className={rows.mark}>
						<ComputerIcon />
					</span>
					<span className={rows.key}>
						{t("machines")}
						<span className={rows.detail} id={machinesId}>
							{t("fromRadius", fromRadius)}
						</span>
					</span>
					<ChevronRightIcon />
				</button>
			</div>
			<ErrorLine text={remoteAction.error} />
		</section>
	);
}

const SETTINGS = { kind: "settings" } as const;

/** A row: its icon, its title, its end (a Turn on, a state). */
function Row({ Icon, title, end }: { readonly Icon: ComponentType; readonly title: string; readonly end: ReactNode }) {
	return (
		<div className={rows.row}>
			<span aria-hidden="true" className={rows.mark}>
				<Icon />
			</span>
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
