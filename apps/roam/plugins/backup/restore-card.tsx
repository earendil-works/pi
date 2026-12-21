// The owner's restore card (`RestoreBackup`), on a new Pi only, unframed and with no title of its own (Home's restore
// act holds it under its own head): where the backup is, whose, then Restore, with the old Pi's recovery key typed when
// the owner has it (optional, hidden as a credential's field is, with Show; forgotten when the owner leaves the step; a
// key that opens none of the backup's logins refuses the restore). The Pis found are shown by the machine each ran on,
// when it last backed up and how many sessions a restore takes: what a person tells two Pis of one machine apart by,
// where a device id would be a random string. Given an `entry` (the place's way into the restore), it draws that
// instead of the card, under the same rule: the owner's, while the Pi is new; nothing while that is read or a read failed.
//
// The restore runs on the server whether or not the page stays. A stuck one (its mark couldn't be removed) says so: the
// Pi's next start may become the restored Pi. Once staged, the card waits for the page's connection to go and come back
// (the server restarted as the restored Pi) and reloads the page. Nothing once the Pi is in use: a restore replaces the
// Pi whole.
//
// A backup folder is on one of the Pi's machines, so the card also lists and adds machines: a folder on a machine
// skipped in the first start's Machines step needs that machine first.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type Problem, type WorkspaceId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import {
	type Access,
	AddThing,
	ErrorLine,
	type Held,
	PageConnection,
	RowList,
	RowNote,
	useAction,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type BackupId, BackupKind, type PiBackup, type TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./restore-card.module.css";

/**
 * The card, or `entry` instead, for Pi's owner; nothing for anyone else or while Pi loads, why when its read failed (the
 * card only: an entry is just left out).
 */
export function RestoreCard({ entry }: { readonly entry?: ReactNode }) {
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
			return entry === undefined ? <Failed error={hold.error} /> : null;
		case "ready": {
			const { info } = hold.held.data;
			return info.present ? <RestoreIn entry={entry} pi={info.workspace} /> : null;
		}
	}
}

/** The card saying why a read it needs failed (`error`). */
function Failed({ error }: { readonly error: string }) {
	return (
		<div data-backup-restore="">
			<ErrorLine text={error} />
		</div>
	);
}

/** What the card reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** Where the owner is in choosing a restore: where the backup is, or whose. */
type Step =
	| { readonly kind: "where" }
	| { readonly kind: "whose"; readonly target: TargetChoice; readonly backups: readonly PiBackup[] };

/** The backup thing in Pi `pi`, once listed, with the card or `entry`; why when its listing failed (the card only). */
function RestoreIn({ pi, entry }: { readonly pi: WorkspaceId; readonly entry: ReactNode | undefined }) {
	const listed = useThings(pi, { kind: BackupKind });
	switch (listed.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return entry === undefined ? <Failed error={listed.error} /> : null;
		case "ready": {
			const row = listed.rows[0];
			if (row === undefined) return null;
			const thing = idOf(BackupKind, row);
			return entry === undefined ? <Restore pi={pi} thing={thing} /> : <Entry entry={entry} pi={pi} thing={thing} />;
		}
	}
}

/** The card for the owner of Pi `pi`, over its backup thing `thing`, while the Pi is new; why when its hold failed. */
function Restore({ pi, thing }: { readonly pi: WorkspaceId; readonly thing: BackupId | undefined }) {
	const hold = useThing(BackupKind, pi, thing, RESTORING);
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

/** `entry` while Pi `pi`'s backup thing `thing` says the Pi is new; nothing before, after or when that read fails. */
function Entry({
	pi,
	thing,
	entry,
}: {
	readonly pi: WorkspaceId;
	readonly thing: BackupId | undefined;
	readonly entry: ReactNode;
}) {
	const hold = useThing(BackupKind, pi, thing, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const isNew = useIsNew(held?.can.manage, useAction(held));
	return isNew === true ? entry : null;
}

/** What the entry reads of the backup thing: nothing (`isNew` is a call). */
const NO_READ = [] as const;

/** The restore's steps over the held backup thing `held` in Pi `pi`, while the Pi is new. */
function Steps({
	pi,
	held,
}: {
	readonly pi: WorkspaceId;
	readonly held: Held<typeof BackupKind.contract, typeof RESTORING>;
}) {
	const { t } = useMessages(messages);
	const problemText = useProblemText();
	const manage = held.can.manage;
	const progress = held.data.restoring;
	const action = useAction(held);
	// The restore's own call: a refusal after it began is `restoring`'s (failed, with why), one before it is this one's.
	const restoring = useAction(held);
	// The looks for backups: a place picked while the last look is out looks too (`overlap`), the earlier one aborted
	// and its answer, refusal or pending dropped: only the latest pick's backups are offered.
	const looking = useAction(held);
	const latestLook = useRef<AbortController | undefined>(undefined);
	const [step, setStepTo] = useState<Step>({ kind: "where" });
	// The old Pi's recovery key, typed before Restore (empty: none), hidden unless shown, as a credential's field is.
	const [key, setKey] = useState("");
	const [keyShown, setKeyShown] = useState(false);
	// Leaving the step (Back, another target) forgets the key typed there.
	const setStep = (next: Step) => {
		setKey("");
		setKeyShown(false);
		setStepTo(next);
	};
	const isNew = useIsNew(manage, action);
	if (manage === undefined || isNew !== true) return null;
	if (progress.kind === "pulling") return <Pulling done={progress.done} manage={manage} total={progress.total} />;
	if (progress.kind === "staged") return <Restored />;
	if (progress.kind === "stuck") return <Stuck problem={progress.problem} />;
	const look = async (target: TargetChoice) => {
		latestLook.current?.abort();
		const mine = new AbortController();
		latestLook.current = mine;
		const found = await looking.overlap(async (ctx) => {
			try {
				return await manage.backupsIn(target, withAbortSignal(mine.signal, ctx));
			} catch (error) {
				// Overtaken by a later pick (aborted: its call ends at once): its refusal is no one's to read.
				if (latestLook.current !== mine) return [];
				throw error;
			}
		});
		// Only the latest pick's answer is offered.
		if (found.kind === "done" && latestLook.current === mine)
			setStep({ kind: "whose", target, backups: found.value });
	};
	const fromFolder = (location: Location) =>
		look({ type: "folder", settings: { machine: location.machine, path: location.folder } });
	const restore = (target: TargetChoice, device: string) =>
		restoring.run((ctx) =>
			manage.restore({ target, device, ...(key.trim() === "" ? {} : { key: key.trim() }) }, ctx),
		);
	const back = (
		<Button
			className={styles.quiet}
			density="compact"
			hierarchy="tertiary"
			onClick={() => setStep({ kind: "where" })}
		>
			{t("restoreBack")}
		</Button>
	);
	return (
		<Stack align="stretch" data-backup-restore="" gap="small">
			{progress.kind === "failed" ? <ErrorLine text={problemText(progress.problem)} /> : null}
			{step.kind === "where" ? (
				<>
					{/* One line, its words then where the backup is, wrapping under each other where the card is narrow. */}
					<Stack align="center" direction="row" gap="auto" wrap="wrap">
						<Text>{t("restoreWhy")}</Text>
						<Stack align="center" className={styles.actions} direction="row" gap="small">
							<LocationPicker
								empty={messages.message("restoreFolder")}
								look="pill"
								onChange={fromFolder}
								value={null}
								workspace={pi}
							/>
							<RadiusButton
								onClick={() => look({ type: "radius", settings: {} })}
								pending={looking.pending}
								pi={pi}
							/>
						</Stack>
					</Stack>
					<RestoreMachines pi={pi} />
				</>
			) : step.backups.length === 0 ? (
				<Stack align="center" direction="row" gap="auto" wrap="wrap">
					<Text data-backup-restore-none="">{t("restoreNone")}</Text>
					{back}
				</Stack>
			) : (
				<>
					<Text>{t("restoreWhose")}</Text>
					<Stack align="center" direction="row" gap="small">
						<Input
							aria-label={t("restoreKey")}
							autoComplete="off"
							className={styles.keyField}
							data-backup-restore-key=""
							onChange={(event) => setKey(event.currentTarget.value)}
							placeholder={t("restoreKey")}
							spellCheck={false}
							type={keyShown ? "text" : "password"}
							value={key}
						/>
						<Button
							className={styles.quiet}
							data-backup-restore-key-show=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => setKeyShown(!keyShown)}
							type="button"
						>
							{keyShown ? t("restoreKeyHide") : t("restoreKeyShow")}
						</Button>
					</Stack>
					<RowNote>{t("restoreKeyNote")}</RowNote>
					<Stack align="end" gap="small">
						{step.backups.map(({ device, name, backedUpAt, sessions }) => (
							<Button
								className={styles.choice}
								data-backup-restore-device={device}
								disabled={looking.pending || restoring.pending}
								hierarchy="secondary"
								key={device}
								onClick={() => restore(step.target, device)}
							>
								{name ?? t("restoreUnnamed")}{" "}
								<span className={styles.details}>
									{t("restoreDetails", backedUpAt, backedUpAt === null ? 0 : daysBefore(backedUpAt), sessions)}
								</span>
							</Button>
						))}
						{back}
					</Stack>
				</>
			)}
			<ErrorLine text={action.error ?? looking.error} />
			{progress.kind === "failed" ? null : <ErrorLine text={restoring.error} />}
		</Stack>
	);
}

/**
 * Whether the Pi is new (no session made yet), as Manage `manage` answers it; `undefined` until it answered. Asked once
 * per grant: whether the Pi is new does not change while the card shows (a session made elsewhere is caught by
 * `restore`, which asks again). A read, not a press: one asked again while the last is out (a new grant, StrictMode's
 * replayed effect) overlaps it (`run` would answer busy), the earlier one aborted at its effect's cleanup, as the looks
 * are: its call ends at once, before the later one's answer, and its refusal is dropped, so only the latest read is
 * shown (its failure the caller's `ErrorLine` under `action`).
 */
function useIsNew(
	manage: Access<typeof BackupKind.contract, "manage"> | undefined,
	action: { readonly overlap: ReturnType<typeof useAction>["overlap"] },
): boolean | undefined {
	const [isNew, setIsNew] = useState<boolean>();
	const { overlap } = action;
	useEffect(() => {
		if (manage === undefined) return;
		const asking = new AbortController();
		void overlap(async (ctx) => {
			try {
				return await manage.isNew({}, withAbortSignal(asking.signal, ctx));
			} catch (error) {
				// Overtaken by a later read (aborted: its call ends at once): its refusal is no one's to read, and it
				// answers `undefined` (no answer), which sets nothing below.
				if (asking.signal.aborted) return undefined;
				throw error;
			}
		}).then((asked) => {
			// `undefined`: the read was overtaken (above).
			if (asked.kind === "done" && asked.value !== undefined) setIsNew(asked.value);
		});
		return () => asking.abort();
	}, [manage, overlap]);
	return isNew;
}

/** A restore pulling: how far it is (`done` of `total` sessions looked at), what it means meanwhile, and Cancel. */
function Pulling({
	done,
	total,
	manage,
}: {
	readonly done: number;
	readonly total: number;
	readonly manage: Access<typeof BackupKind.contract, "manage">;
}) {
	const { t } = useMessages(messages);
	const cancelling = useAction(manage);
	return (
		<Stack data-backup-restore="pulling" gap="small">
			<Text data-backup-restore-progress="">{t("restorePulling", done, total)}</Text>
			<Text>{t("restoreElsewhere")}</Text>
			<Stack align="start" direction="row" gap="small">
				<Button
					data-backup-restore-cancel=""
					disabled={cancelling.pending}
					hierarchy="secondary"
					onClick={() => cancelling.run((ctx) => manage.cancelRestore({}, ctx))}
				>
					{t("restoreCancel")}
				</Button>
			</Stack>
			<ErrorLine text={cancelling.error} />
		</Stack>
	);
}

/**
 * A restore stuck (`stuck`): it failed once its mark may have been written, and the mark couldn't be removed. The Pi
 * stays held and its next start may become the restored Pi: the card says so, with no steps to try again.
 */
function Stuck({ problem }: { readonly problem: Problem }) {
	const problemText = useProblemText();
	return (
		<div data-backup-restore="stuck">
			<ErrorLine text={problemText(problem)} />
		</div>
	);
}

/** A problem's text in the reader's words, with its details after it. */
function useProblemText(): (problem: Problem) => string {
	const text = useMessageText();
	return (problem) =>
		problem.details === "" ? text(problem.message) : `${text(problem.message)} (${problem.details})`;
}

/** A restore staged: the card that waits for the restarted Pi and reloads into it. */
function Restored() {
	return (
		<div data-backup-restore="staged">
			<ReloadWhenBack />
		</div>
	);
}

/** What the Radius button reads of the Radius thing: its sign-in. */
const ACCOUNT = ["account"] as const;

/** Restore from Radius, once Pi `pi` is signed in to Radius; nothing before (nor while the Radius plugin is off). */
function RadiusButton({
	pi,
	pending,
	onClick,
}: {
	readonly pi: WorkspaceId;
	readonly pending: boolean;
	readonly onClick: () => void;
}) {
	const { t } = useMessages(messages);
	const listed = useThings(pi, { kind: RadiusAccount });
	const row = listed.kind === "ready" ? listed.rows[0] : undefined;
	const hold = useThing(RadiusAccount, pi, row === undefined ? undefined : idOf(RadiusAccount, row), ACCOUNT);
	if (hold.kind !== "ready" || hold.held.data.account.status !== "signedIn") return null;
	return (
		<Button
			data-backup-restore-radius=""
			density="compact"
			disabled={pending}
			hierarchy="secondary"
			onClick={onClick}
		>
			{t("radius")}
		</Button>
	);
}

/** How many days before today time `at` (milliseconds since the epoch) is, by calendar days in the reader's zone. */
function daysBefore(at: number): number {
	const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
	return Math.round((startOf(new Date()) - startOf(new Date(at))) / DAY_MS);
}

/** A day, in milliseconds (a day with a clock change is rounded to one). */
const DAY_MS = 86_400_000;

/** What the card reads of the backup thing: how a restore stands (Manage's; followed while the card shows). */
const RESTORING = ["restoring"] as const;

/**
 * The machines a backup folder may be on, Pi `pi`'s connected ones, and Add a machine: a line that a folder needs its
 * machine first, another pointing at Add a machine while This device is the only one.
 */
function RestoreMachines({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const machines = useMachines(pi);
	const rows = machines.kind === "ready" ? machines.rows : undefined;
	const [adding, setAdding] = useState(false);
	return (
		<Stack gap="small">
			<Text data-backup-restore-machines-line="">
				{rows !== undefined && rows.length <= 1 ? t("restoreOnlyThisDevice") : t("restoreOnMachine")}
			</Text>
			{machines.kind === "failed" ? <ErrorLine text={machines.error} /> : null}
			{rows === undefined || rows.length === 0 ? null : (
				<RowList>
					{rows.map((machine) => (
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
