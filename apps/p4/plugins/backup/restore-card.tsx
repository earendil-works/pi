// The owner's restore (`RestoreBackup`), on a new Pi only, unframed (Home's restore act holds it under its own head):
// what a restore does, where the backup is (a folder on one of the Pi's machines, or the Pi's Radius account, signed in
// to there when it isn't yet), whose backup, the old Pi's recovery key, then Restore. The key is optional, hidden as a
// credential's field is, with Show; forgotten when the owner changes where or whose; a key that opens none of the
// backup's logins refuses the restore. The Pis found are shown by the machine each ran on, when it last backed up and
// how many sessions a restore takes: what a person tells two Pis of one machine apart by, where a device id would be a
// random string. The newest backup (`backupsIn` lists newest first) is picked to begin with. Elanor's parts: each
// question a fieldset of radios (whose backup a dropdown past five, Elanor's rule for radios), the key a Field with
// Input, Stack for the layout; the restore's bar the native one (Elanor has no progress component).
//
// The restore runs on the server whether or not the page stays: a bar and "N of M sessions", with Cancel. A stuck one
// (its mark couldn't be removed) says so: the Pi's next start may become the restored Pi. Once staged, it waits for the
// page's connection to go and come back (the server restarted as the restored Pi) and reloads the page. Nothing once
// the Pi is in use: a restore replaces the Pi whole.
//
// A backup folder is on one of the Pi's machines: a folder on a machine skipped in the first start's Machines step
// needs that machine first, so the folder's line offers Add a machine.

import {
	Button,
	Dropdown,
	Field,
	Fieldset,
	Input,
	Radio,
	SelectionControlAndLabel,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import { type IdOf, idOf, PI_WORKSPACE, type Problem, type WorkspaceId, withAbortSignal } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	type Access,
	AddThing,
	ErrorLine,
	FolderIcon,
	type Held,
	PageConnection,
	RowList,
	useAction,
	useComponent,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { SignInPress } from "@earendil-works/p4/v1/web/auth";
import { ProviderMark } from "@earendil-works/p4/v1/web/providers";
import { LocationPicker } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { type BackupId, BackupKind, type PiBackup, type TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./restore-card.module.css";

/** The restore, for Pi's owner; nothing for anyone else or while Pi loads, why when its read failed. */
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

/** The restore saying why a read it needs failed (`error`). */
function Failed({ error }: { readonly error: string }) {
	return (
		<div className={styles.restore} data-backup-restore="">
			<ErrorLine text={error} />
		</div>
	);
}

/** What the restore reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** Where the backup is: a folder on one of the Pi's machines, or the Pi's Radius account. */
type Source = "folder" | "radius";

/** The latest look's answer: the backups found at `target`. */
type Found = { readonly target: TargetChoice; readonly backups: readonly PiBackup[] };

/** The backup thing in Pi `pi`, once listed; why when its listing failed. */
function RestoreIn({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { kind: BackupKind });
	switch (listed.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <Failed error={listed.error} />;
		case "ready": {
			const row = listed.rows[0];
			return row === undefined ? null : <Restore pi={pi} thing={idOf(BackupKind, row)} />;
		}
	}
}

/** The restore for the owner of Pi `pi`, over its backup thing `thing`, while the Pi is new; why when its hold failed. */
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
	const radius = useRadius(pi);
	const Mark = useComponent(ProviderMark);
	const [source, setSource] = useState<Source>("folder");
	const [folder, setFolder] = useState<Location | null>(null);
	const [offered, setOfferedTo] = useState<Found>();
	const [pick, setPick] = useState<string>();
	// The old Pi's recovery key, typed before Restore (empty: none), hidden unless shown, as a credential's field is.
	const [key, setKey] = useState("");
	const [keyShown, setKeyShown] = useState(false);
	// A change of where the backup is (another source, folder or look) forgets the pick and the key typed for it.
	const setOffered = (next: Found | undefined) => {
		setKey("");
		setKeyShown(false);
		setPick(next?.backups[0]?.device);
		setOfferedTo(next);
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
		if (found.kind === "done" && latestLook.current === mine) setOffered({ target, backups: found.value });
	};
	const lookInFolder = (location: Location) =>
		look({ type: "folder", settings: { machine: location.machine, path: location.folder } });
	const lookInRadius = () => look({ type: "radius", settings: {} });
	const choose = (next: Source) => {
		// A look still out is for the source left: aborted, its answer dropped.
		latestLook.current?.abort();
		latestLook.current = undefined;
		setSource(next);
		setOffered(undefined);
		if (next === "folder" && folder !== null) void lookInFolder(folder);
		if (next === "radius" && radius.kind === "signedIn") void lookInRadius();
	};
	const restore = (target: TargetChoice, device: string) =>
		restoring.run((ctx) =>
			manage.restore({ target, device, ...(key.trim() === "" ? {} : { key: key.trim() }) }, ctx),
		);
	return (
		<Stack align="stretch" className={styles.restore} data-backup-restore="" gap="large">
			{progress.kind === "failed" ? <ErrorLine text={problemText(progress.problem)} /> : null}
			<Text className={styles.lead}>{t("restoreLead")}</Text>
			<Stack align="stretch" gap="medium">
				<Choices
					label={t("restoreWhere")}
					onChange={(next) => choose(next === "radius" ? "radius" : "folder")}
					value={source}
				>
					<Choice
						data={{ "data-backup-restore-source": "folder" }}
						mark={<FolderIcon />}
						sub={t("restoreFolderWhere")}
						value="folder"
					>
						{t("restoreFolder")}
					</Choice>
					{radius.kind === "none" ? null : (
						<Choice
							data={{ "data-backup-restore-radius": "" }}
							mark={Mark === undefined ? undefined : <Mark providerType="radius" />}
							sub={
								radius.kind === "signedIn"
									? t("restoreRadiusSignedIn", radius.user, radius.organization)
									: t("restoreRadiusSignedOut")
							}
							value="radius"
						>
							{t("radius")}
						</Choice>
					)}
				</Choices>
				{source === "folder" ? (
					<FolderField
						folder={folder}
						onPick={(location) => {
							setFolder(location);
							void lookInFolder(location);
						}}
						pi={pi}
					/>
				) : radius.kind === "signedOut" ? (
					<RadiusSignIn onSignedIn={() => void lookInRadius()} pi={pi} radius={radius.id} />
				) : null}
			</Stack>
			{offered === undefined ? null : offered.backups.length === 0 ? (
				<Text className={styles.sub} data-backup-restore-none="">
					{t("restoreNone")}
				</Text>
			) : (
				<>
					<WhoseBackup backups={offered.backups} onPick={setPick} pick={pick} />
					<KeyField onChange={setKey} onShow={() => setKeyShown(!keyShown)} shown={keyShown} value={key} />
					<Button
						className={styles.go}
						data-backup-restore-go=""
						disabled={pick === undefined || looking.pending || restoring.pending}
						hierarchy="primary"
						onClick={() => {
							if (pick !== undefined) void restore(offered.target, pick);
						}}
						pending={restoring.pending}
					>
						{t("restoreGo")}
					</Button>
				</>
			)}
			<ErrorLine text={action.error ?? looking.error} />
			{progress.kind === "failed" ? null : <ErrorLine text={restoring.error} />}
		</Stack>
	);
}

/**
 * Whether the Pi is new (no session made yet), as Manage `manage` answers it; `undefined` until it answered. Asked once
 * per grant: whether the Pi is new does not change while the restore shows (a session made elsewhere is caught by
 * `restore`, which asks again). A read, not a press: one asked again while the last is out (a new grant, StrictMode's
 * replayed effect) overlaps it (`run` would answer busy), the earlier one aborted at its effect's cleanup, as the looks
 * are: its call ends at once, before the later one's answer, and its refusal is dropped, so only the latest read is
 * shown (its failure the caller's `ErrorLine` under `action`).
 */
export function useIsNew(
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

/** A question with one answer, Elanor's radio group (`label` its legend), `value` checked (`null`: none). */
function Choices({
	label,
	value,
	onChange,
	children,
}: {
	readonly label: string;
	readonly value: string | null;
	readonly onChange: (value: string) => void;
	readonly children: ReactNode;
}) {
	return (
		<Fieldset.Root
			render={
				<Radio.Group
					// Elanor's group hands its value back untyped; every choice's value is a string.
					onValueChange={(next: unknown) => onChange(next as string)}
					value={value}
				/>
			}
		>
			<Fieldset.Legend>{label}</Fieldset.Legend>
			<Stack align="stretch" gap="small">
				{children}
			</Stack>
		</Fieldset.Root>
	);
}

/** An answer: its radio and its label, a mark (optional), its title `children` and its line `sub`. */
function Choice({
	value,
	sub,
	mark,
	data,
	children,
}: {
	readonly value: string;
	readonly sub: string;
	readonly mark?: ReactNode;
	readonly data: Readonly<Record<`data-${string}`, string>>;
	readonly children: ReactNode;
}) {
	return (
		<SelectionControlAndLabel
			className={styles.choice}
			control={
				<Radio.Root {...data} value={value}>
					<Radio.Indicator />
				</Radio.Root>
			}
		>
			<span className={styles.answer}>
				{mark === undefined ? null : (
					<span aria-hidden="true" className={styles.mark}>
						{mark}
					</span>
				)}
				<span className={styles.text}>
					<span className={styles.title}>{children}</span>
					<span className={styles.sub}>{sub}</span>
				</span>
			</span>
		</SelectionControlAndLabel>
	);
}

/** Radio answers up to this many backups; more go in a dropdown (Elanor: radios for two to five options). */
const MOST_AS_RADIOS = 5;

/** Whose backup: `backups` (newest first), `pick` chosen, as radios or, past five, a dropdown. */
function WhoseBackup({
	backups,
	pick,
	onPick,
}: {
	readonly backups: readonly PiBackup[];
	readonly pick: string | undefined;
	readonly onPick: (device: string) => void;
}) {
	const { t } = useMessages(messages);
	const line = ({ backedUpAt, sessions }: PiBackup) =>
		t("restoreBackup", backedUpAt, backedUpAt === null ? 0 : daysBefore(backedUpAt), sessions);
	if (backups.length <= MOST_AS_RADIOS)
		return (
			<Choices label={t("restoreWhose")} onChange={onPick} value={pick ?? null}>
				{backups.map((backup) => (
					<Choice
						data={{ "data-backup-restore-device": backup.device }}
						key={backup.device}
						sub={line(backup)}
						value={backup.device}
					>
						{backup.name ?? t("restoreUnnamed")}
					</Choice>
				))}
			</Choices>
		);
	const items = backups.map((backup) => ({
		value: backup.device,
		label: `${backup.name ?? t("restoreUnnamed")} · ${line(backup)}`,
	}));
	return (
		<Dropdown.Root
			items={items}
			// Elanor's dropdown hands its value back untyped; every item's value is a device id.
			onValueChange={(next: unknown) => {
				if (typeof next === "string") onPick(next);
			}}
			value={pick ?? null}
		>
			<Stack align="stretch" gap="small">
				<Dropdown.Label>{t("restoreWhose")}</Dropdown.Label>
				<Dropdown.Trigger data-backup-restore-whose="">
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
			</Stack>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item data-backup-restore-device={item.value} key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/**
 * The backup's folder: the folder picker in a field (a pick looks there, `onPick`), and Add a machine for a folder on
 * a machine the Pi doesn't have yet.
 */
function FolderField({
	pi,
	folder,
	onPick,
}: {
	readonly pi: WorkspaceId;
	readonly folder: Location | null;
	readonly onPick: (location: Location) => void;
}) {
	const { t } = useMessages(messages);
	const [adding, setAdding] = useState(false);
	return (
		<Stack align="stretch" gap="xSmall">
			<RowList>
				<ValueRow
					control={
						<LocationPicker
							empty={messages.message("restoreChoose")}
							look="row"
							onChange={onPick}
							value={folder}
							workspace={pi}
						/>
					}
					data={{ "data-backup-restore-folder": "" }}
					label={t("restoreFolderLabel")}
				/>
			</RowList>
			<Text className={styles.sub}>
				{t("restoreOtherMachine")}{" "}
				<Button
					className={styles.inline}
					data-backup-restore-add-machine=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => setAdding(true)}
				>
					{t("restoreAddMachine")}
				</Button>
			</Text>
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

/** The recovery key's field (Elanor's), `value` hidden unless `shown`, Show or Hide (`onShow`) beside it, its note. */
function KeyField({
	value,
	shown,
	onChange,
	onShow,
}: {
	readonly value: string;
	readonly shown: boolean;
	readonly onChange: (value: string) => void;
	readonly onShow: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Field.Root>
			<Field.Label>{t("restoreKey")}</Field.Label>
			<Stack align="center" direction="row" gap="xSmall">
				<Input
					autoComplete="off"
					className={styles.keyInput}
					data-backup-restore-key=""
					onChange={(event) => onChange(event.currentTarget.value)}
					spellCheck={false}
					type={shown ? "text" : "password"}
					value={value}
				/>
				<Button data-backup-restore-key-show="" hierarchy="tertiary" onClick={onShow} type="button">
					{shown ? t("restoreKeyHide") : t("restoreKeyShow")}
				</Button>
			</Stack>
			<Field.Description>{t("restoreKeyNote")}</Field.Description>
		</Field.Root>
	);
}

/** What the restore reads of the Radius thing: its sign-in. */
const ACCOUNT = ["account"] as const;

/** The Pi's Radius sign-in as the restore offers it: none (no Radius thing here), signed out (its id), or signed in. */
type RadiusSignInState =
	| { readonly kind: "none" }
	| { readonly kind: "signedOut"; readonly id: IdOf<typeof RadiusAccount> }
	| { readonly kind: "signedIn"; readonly user: string; readonly organization: string };

/** Pi `pi`'s Radius sign-in (`none` while it loads, and while the Radius plugin is off). */
function useRadius(pi: WorkspaceId): RadiusSignInState {
	const listed = useThings(pi, { kind: RadiusAccount });
	const row = listed.kind === "ready" ? listed.rows[0] : undefined;
	const id = row === undefined ? undefined : idOf(RadiusAccount, row);
	const hold = useThing(RadiusAccount, pi, id, ACCOUNT);
	if (id === undefined || hold.kind !== "ready") return { kind: "none" };
	const { account } = hold.held.data;
	return account.status === "signedIn"
		? { kind: "signedIn", user: account.user, organization: account.organization }
		: { kind: "signedOut", id };
}

/** The Radius sign-in's methods the restore offers: the browser's (the tab comes back by itself). */
const OAUTH = ["oauth"] as const;

/**
 * Sign in to Radius, Pi `pi`'s Radius thing `radius` signed in with the finished attempt, then `onSignedIn`; while the
 * browser tab is out it says to finish there. Nothing while the auth plugin is off.
 */
function RadiusSignIn({
	pi,
	radius,
	onSignedIn,
}: {
	readonly pi: WorkspaceId;
	readonly radius: IdOf<typeof RadiusAccount>;
	readonly onSignedIn: () => void;
}) {
	const { t } = useMessages(messages);
	const Press = useComponent(SignInPress);
	const hold = useThing(RadiusAccount, pi, radius, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const manage = held?.can.manage;
	const signingIn = useAction(held);
	if (Press === undefined) return null;
	return (
		<Stack align="stretch" gap="xSmall">
			<Press
				flow={flowOf(RadiusAccount)}
				methods={OAUTH}
				name={t("radius")}
				onDone={(attempt) => {
					if (manage === undefined) return;
					void signingIn
						.run((ctx) => manage.signIn({ attempt }, ctx))
						.then((done) => {
							if (done.kind === "done") onSignedIn();
						});
				}}
			>
				{(press) =>
					press.kind === "none" ? (
						<Text className={styles.sub}>{press.why}</Text>
					) : (
						<Button
							className={styles.go}
							data-backup-restore-sign-in={press.kind}
							disabled={press.kind !== "rest" || manage === undefined || signingIn.pending}
							hierarchy="secondary"
							onClick={press.kind === "rest" ? press.start : undefined}
							pending={press.kind === "waiting" || (press.kind === "rest" && press.pending)}
						>
							{press.kind === "waiting" ? t("restoreSigningIn") : t("restoreSignIn")}
						</Button>
					)
				}
			</Press>
			<ErrorLine text={signingIn.error} />
		</Stack>
	);
}

/** What the sign-in reads of the Radius thing: nothing (its `signIn` is a call). */
const NO_READ = [] as const;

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
		<Stack align="stretch" className={styles.restore} data-backup-restore="pulling" gap="medium">
			<Progress done={done} total={total}>
				<span data-backup-restore-progress="">{t("restorePulling", done, total)}</span>
			</Progress>
			<Text className={styles.sub}>{t("restoreElsewhere")}</Text>
			<Button
				className={styles.go}
				data-backup-restore-cancel=""
				disabled={cancelling.pending}
				hierarchy="secondary"
				onClick={() => cancelling.run((ctx) => manage.cancelRestore({}, ctx))}
			>
				{t("restoreCancel")}
			</Button>
			<ErrorLine text={cancelling.error} />
		</Stack>
	);
}

/**
 * A restore's bar, `done` of `total` (none known yet: no value, the bar waiting), its words `children` naming it and
 * read out as they change. The native progress bar: Elanor has no progress component (its Meter is a measurement).
 */
function Progress({
	done,
	total,
	children,
}: {
	readonly done: number;
	readonly total: number;
	readonly children: ReactNode;
}) {
	const id = useId();
	return (
		<Stack align="stretch" className={styles.progress} gap="small">
			<progress
				aria-labelledby={id}
				className={styles.bar}
				max={Math.max(total, 1)}
				value={total === 0 ? undefined : done}
			/>
			<output id={id}>{children}</output>
		</Stack>
	);
}

/**
 * A restore stuck (`stuck`): it failed once its mark may have been written, and the mark couldn't be removed. The Pi
 * stays held and its next start may become the restored Pi: the restore says so, with no steps to try again.
 */
function Stuck({ problem }: { readonly problem: Problem }) {
	const problemText = useProblemText();
	return (
		<div className={styles.restore} data-backup-restore="stuck">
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

/** A restore staged: the full bar, waiting for the restarted Pi and reloading into it. */
function Restored() {
	return (
		<div className={styles.restore} data-backup-restore="staged">
			<Progress done={1} total={1}>
				<ReloadWhenBack />
			</Progress>
		</div>
	);
}

/** How many days before today time `at` (milliseconds since the epoch) is, by calendar days in the reader's zone. */
function daysBefore(at: number): number {
	const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
	return Math.round((startOf(new Date()) - startOf(new Date(at))) / DAY_MS);
}

/** A day, in milliseconds (a day with a clock change is rounded to one). */
const DAY_MS = 86_400_000;

/** What the restore reads of the backup thing: how a restore stands (Manage's; followed while it shows). */
const RESTORING = ["restoring"] as const;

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
	return <span data-backup-restored="">{t("restoreDone")}</span>;
}
