// What a Radius sign-in gives beside the models (`RadiusRows`), under the returning Home's act: "Radius", whom the Pi is
// signed in as (the organization alone where Radius names nobody), and each thing's state. Every row is real: opening
// this Pi from anywhere is the Radius thing's remote access, a switch (`setRemote`); backups of this Pi are the backup
// thing's, on while it is on and goes to Radius, else coming soon (backups can't be turned on yet); machines are This
// device and the owner's machines at Radius, the row opening the Radius thing's settings. The first run's Connected act
// asks for remote access with that switch's row alone (`RemoteOffer`): a Radius sign-in leaves it off, as it opens the
// Pi to the owner's Radius account, and without the ask a first run that goes straight on into Coding never meets it.

import { Switch } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { RadiusAccount, RadiusModels } from "@earendil-works/pi-roam/v1/radius";
import {
	type Access,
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
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useId } from "react";
import { messages } from "./messages.ts";
import { Mark } from "./provider-mark.tsx";
import styles from "./radius-rows.module.css";
import rows from "./value-rows.module.css";

/** What the rows read of the Radius thing. */
const RADIUS = ["account", "remote", "machines"] as const;

/** What the rows read of the backup thing. */
const BACKUP = ["enabled", "target"] as const;

/** The rows (see the file's head); nothing while the Pi is not signed in to Radius. */
export function RadiusRows({ pi }: { readonly pi: WorkspaceId }) {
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
	return (
		<section aria-labelledby="home-radius-label" className={styles.group} data-home-radius="">
			<div className={styles.head}>
				<span aria-hidden="true" className={styles.mark}>
					<Mark kind={RadiusModels.name} name={t("radius")} />
				</span>
				<h3 className={styles.label} id="home-radius-label">
					{t("radius")}
				</h3>
			</div>
			<p className={styles.why}>
				{account.user === null ? account.organization : t("radiusAccount", account.user, account.organization)}
			</p>
			<div className={rows.rows}>
				<RemoteRow manage={radiusHeld.can.manage} on={remoteOn} />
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
		</section>
	);
}

const SETTINGS = { kind: "settings" } as const;

/** What the offer reads of the Radius thing. */
const OFFER = ["account", "remote"] as const;

/** The first run's ask for remote access (see the file's head): nothing while the Pi is not signed in to Radius. */
export function RemoteOffer({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { from: "here" });
	const radiusId =
		listed.kind === "ready" ? listed.rows.map((row) => idOf(RadiusAccount, row)).find(Boolean) : undefined;
	const radius = useThing(RadiusAccount, pi, radiusId, OFFER);
	if (radius.kind !== "ready") return null;
	// Read before returning: a member read is used on every path.
	const { account, remote } = radius.held.data;
	if (account.status !== "signedIn") return null;
	return (
		<div className={rows.rows} data-home-remote-offer="">
			<RemoteRow manage={radius.held.can.manage} on={remote} />
		</div>
	);
}

/**
 * Opening this Pi from anywhere: the switch turning the Radius thing's remote access on and off, read only without
 * Manage's `setRemote`; its failure under the row. The row is the switch's label: a press anywhere on it turns it, and
 * a phone's sheet starts no swipe from a label (it takes the press from a bare switch).
 */
function RemoteRow({
	on,
	manage,
}: {
	readonly on: boolean;
	readonly manage: Access<typeof RadiusAccount.contract, "manage"> | undefined;
}) {
	const { t } = useMessages(messages);
	const control = useId();
	const title = useId();
	const hint = useId();
	const action = useAction(manage);
	const setRemote = manage?.setRemote;
	return (
		<>
			<label className={rows.row} htmlFor={control}>
				<span aria-hidden="true" className={rows.mark}>
					<PublicIcon />
				</span>
				<span className={rows.key}>
					<span id={title}>{t("openAnywhere")}</span>
					<span className={rows.detail} id={hint}>
						{t("openAnywhereHint")}
					</span>
				</span>
				<Switch.Root
					aria-describedby={hint}
					aria-labelledby={title}
					checked={on}
					data-home-remote=""
					disabled={setRemote === undefined || action.pending}
					id={control}
					onCheckedChange={(next) => void action.run((ctx) => setRemote?.({ on: next }, ctx))}
				>
					<Switch.Thumb />
				</Switch.Root>
			</label>
			<ErrorLine text={action.error} />
		</>
	);
}

/** A row: its icon, its title, its end (a state). */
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
