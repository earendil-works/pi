// The SSH host's Settings part, for Edit. One column, desktop and phone alike.
// Shown from above it is read only: words, nothing to press. A person with Use only sees none of it. A new host or port
// first passes the host-key check. Trust selects the keys; Save writes the connection and any replacement sign-in.
// Of tests that overlap, only the one started last shows.

import { Button, Form, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	ErrorLine,
	type Hold,
	RowHeading,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useThing,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type AddressDraft, AddressFields, addressOf } from "./address-fields.tsx";
import { type SignInChoice, type SignInView, type SshAddress, SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshDraft, type TestArgs } from "./own.ts";
import {
	freshSignIn,
	PublicKey,
	readySignIn,
	type SignInDraft,
	SignInFields,
	signInComplete,
	useSignInMethods,
} from "./sign-in-fields.tsx";
import { DRAFT, DraftLine } from "./ssh-host-make.tsx";
import { Details, TestPanel } from "./test-panel.tsx";

/** The host as Edit gives it. */
type Editing = Access<typeof SshHost.contract, "edit">;

/** The Settings part: see the file's head. */
export function SshHostSettings({ workspace, thing, readOnly, held }: ThingSettingsProps<typeof SshHost>) {
	const edit = held.can.edit;
	const address = useWatch(edit?.address);
	const signIn = useWatch(edit?.signIn);
	const editable = edit !== undefined && address !== undefined && signIn !== undefined;
	return (
		<>
			{!editable ? null : readOnly ? (
				<ReadHost address={address} edit={edit} signIn={signIn} thing={thing} workspace={workspace} />
			) : (
				<HostSettings address={address} edit={edit} signIn={signIn} thing={thing} workspace={workspace} />
			)}
			<MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />
		</>
	);
}

/**
 * The part for a held host with Edit: the address as edited (else the host's own, followed), the trust and the
 * sign-in being replaced, the acts over them (a test, saving the draft, staging a key), each its own
 * pending state and refusal, one at a time, the fields frozen while one is out; then its sections.
 */
function HostSettings({
	workspace,
	thing,
	edit,
	address,
	signIn,
}: {
	readonly workspace: ThingSettingsProps<typeof SshHost>["workspace"];
	readonly thing: ThingSettingsProps<typeof SshHost>["thing"];
	readonly edit: Editing;
	readonly address: SshAddress;
	readonly signIn: SignInView;
}) {
	const { t } = useMessages(messages);
	const keys = useThing(SshHost, workspace, thing, HOST_KEY);
	const pins = keys.kind === "ready" ? keys.held.data.hostKey : undefined;
	const drafting = useHeld(SshDraft, { workspace, machine: thing }, DRAFT);
	const draft = drafting.kind === "ready" ? drafting.held : undefined;
	// One per act, so each says its own: a test (the draft's calls: one out keeps the draft held), saving the
	// draft, staging a key.
	const testing = useAction(draft);
	// The fields' own check, automatic: an action of its own (`overlap`), so a press (Trust, Test) is never busy behind
	// it; the newest test's ticket decides what shows.
	const checking = useAction(draft);
	const saving = useAction(edit);
	const staging = useAction(draft);
	// One act at a time: each stages the sign-in being replaced, or saves what another tests. A press may overtake the
	// automatic check (`pressing`), nothing else may.
	const pressing = testing.pending || saving.pending || staging.pending;
	const busy = pressing || checking.pending;
	// Which test started last, a press's or the fields' own check: only its refusal shows, so an older one's never
	// masks or outlives it.
	const [latest, setLatest] = useState<"press" | "check">();
	const saved = useMemo(() => draftOf(address), [address]);
	// The address as edited; none: the host's own, as another editor changes it too.
	const [edited, setEdited] = useState<AddressDraft | undefined>(undefined);
	const typed = edited ?? saved;
	const [trusted, setTrusted] = useState<readonly string[]>([]);
	const [replacing, setReplacing] = useState<SignInDraft | undefined>(undefined);
	// The run this part started, while nothing it tested has changed since, and the sign-in it staged for it.
	const [current, setCurrent] = useState<{ readonly run: string; readonly signIn?: SignInChoice } | undefined>(
		undefined,
	);
	// Taken by each test the part starts and by each change: only the newest test, with nothing changed since, may land.
	// Tests overlap (the fields' own check, Test, Trust on an earlier run's panel) and their answers may come in any
	// order: an older one landing last would leave the panel on a run the server already replaced, or bring back a
	// sign-in cancelled meanwhile.
	const newest = useRef(0);
	// The address the fields' own check last ran for.
	const settled = useRef<SshAddress | undefined>(undefined);
	const run = draft?.data.run;
	const shown = run !== null && run !== undefined && run.run === current?.run ? run : undefined;
	// One object per address typed: the fields' own check runs once for each.
	const checked = useMemo(() => addressOf(typed), [typed]);
	const moved = checked !== undefined && (checked.host !== address.host || checked.port !== address.port);
	const addressChanged = checked !== undefined && (moved || (checked.user ?? "") !== (address.user ?? ""));
	const secret = signIn.kind === "password" || signIn.kind === "pasted";
	// A saved password or pasted key never goes to a new destination: a new host, port or key needs it again, saved with
	// the Connection.
	const needsSecret = (moved || trusted.length > 0) && secret;
	const secretReady = replacing !== undefined && signInComplete(replacing);
	// Pi's key installed with a password: only a test does it, so the new sign-in saves once a test with it passed.
	const installs =
		replacing?.method === "managed" &&
		replacing.install &&
		!(
			shown?.status === "passed" &&
			current?.signIn?.kind === "managed" &&
			current.signIn.handle === replacing.managed?.handle
		);
	const [submitted, setSubmitted] = useState(false);
	// The saved destination and its live list of trusted fingerprints belong to the draft. A live change
	// invalidates even a test or staging call already in flight. Drop handles locally; unused ones expire.
	const bound = useRef({ workspace, thing, address, pins });
	useLayoutEffect(() => {
		const before = bound.current;
		if (
			before.workspace === workspace &&
			before.thing === thing &&
			sameAddress(before.address, address) &&
			before.pins === pins
		)
			return;
		bound.current = { workspace, thing, address, pins };
		newest.current++;
		// The initial list can arrive after typing begins. No replacement was possible before then.
		if (before.pins !== undefined) setEdited(undefined);
		setTrusted([]);
		setReplacing(undefined);
		setCurrent(undefined);
		setSubmitted(false);
		setLatest(undefined);
	}, [workspace, thing, address, pins]);
	useLayoutEffect(
		() => () => {
			newest.current++;
		},
		[],
	);
	// A watch may already have advanced before React commits the new destination.
	const stillHere = (ticket: number) =>
		ticket === newest.current &&
		pins !== undefined &&
		sameAddress(edit.address.value, address) &&
		edit.hostKey.value === pins;
	const section = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const returnFocus = useRef(false);
	useLayoutEffect(() => {
		if (!returnFocus.current || busy || replacing !== undefined) return;
		returnFocus.current = false;
		const button = trigger.current;
		if (button === null) return;
		const { activeElement, body } = button.ownerDocument;
		if (activeElement === body || activeElement === null) button.focus({ preventScroll: true });
	}, [busy, replacing]);
	const changed = () => {
		setSubmitted(false);
		newest.current++;
		setCurrent(undefined);
	};
	/**
	 * Tests the address typed with `keys` (none: the host's own while its host and port stay): the host key only
	 * (`hostKey`), or the whole connection, with the sign-in being replaced, else the saved one where it may go.
	 */
	const testCall = (keys: readonly string[], scope: "hostKey" | "connection") => async (ctx: Context) => {
		if (draft === undefined || checked === undefined || pins === undefined) return;
		const ticket = ++newest.current;
		if (!stillHere(ticket)) return;
		setCurrent(undefined);
		const prepared =
			scope === "connection" && replacing !== undefined && signInComplete(replacing)
				? await readySignIn(replacing, draft.plain, ctx)
				: undefined;
		// Overtaken (a newer test, a change, a cancel) while its sign-in was staged: never sent, nothing of it kept.
		if (!stillHere(ticket)) return;
		if (prepared !== undefined) setReplacing(prepared.draft);
		// The saved sign-in only at its own destination: never at a new host or port, nor a saved secret with new keys.
		const savedHere = !moved && !(keys.length > 0 && secret);
		const choice = scope === "hostKey" ? undefined : (prepared?.choice ?? (savedHere ? SAVED_SIGN_IN : undefined));
		const args: TestArgs = {
			address: checked,
			hostKeys: [...keys],
			...(choice === undefined ? {} : { signIn: choice }),
			...(prepared?.install === undefined ? {} : { install: prepared.install }),
		};
		const started = await draft.plain.test(args, ctx);
		if (!stillHere(ticket)) return;
		setCurrent(prepared === undefined ? { run: started } : { run: started, signIn: prepared.choice });
	};
	/** Runs test `call` on a press (`testing`): the newest test started, so its outcome is the one shown. */
	const pressTest = (call: (ctx: Context) => Promise<void>) =>
		testing.run((ctx) => {
			setLatest("press");
			return call(ctx);
		});
	// A replacement goes to the address on screen. Never offer a separate sign-in write to the old host.
	const connection = addressChanged || trusted.length > 0;
	const canSave =
		!busy &&
		pins !== undefined &&
		checked !== undefined &&
		(!moved || trusted.length > 0) &&
		(replacing === undefined ? connection && !needsSecret : secretReady && !installs && draft !== undefined);
	const save = () => {
		if (!canSave || checked === undefined) return;
		void saving.run(async (ctx) => {
			const ticket = ++newest.current;
			if (!stillHere(ticket)) return;
			const inside = section.current?.contains(document.activeElement) === true;
			setSubmitted(true);
			const fresh =
				replacing !== undefined && draft !== undefined ? await readySignIn(replacing, draft.plain, ctx) : undefined;
			if (!stillHere(ticket)) return;
			if (connection) {
				const withSignIn = fresh === undefined ? {} : { signIn: fresh.choice };
				await edit.setAddress({ address: checked, hostKeys: [...trusted], ...withSignIn }, ctx);
			} else if (fresh !== undefined) await edit.setSignIn({ signIn: fresh.choice }, ctx);
			// Saved: the fields follow the host's address again (frozen while it saved, so nothing newer is lost).
			setEdited(undefined);
			setTrusted([]);
			changed();
			if (fresh !== undefined) {
				// Disabling a focused input can move focus to the document while the save runs.
				returnFocus.current =
					inside &&
					(document.activeElement === document.body || section.current?.contains(document.activeElement) === true);
				setReplacing(undefined);
			}
		});
	};
	const signInOnly = replacing !== undefined && !connection;
	const stageManaged = () =>
		staging.run(async (ctx) => {
			if (draft === undefined || pins === undefined) return;
			const ticket = newest.current;
			if (!stillHere(ticket)) return;
			const managed = await draft.plain.stageManagedKey(ctx);
			if (!stillHere(ticket)) return;
			setReplacing((now) => (now === undefined || now.managed !== undefined ? now : { ...now, managed }));
		});
	const replace = (next: SignInDraft | undefined) => {
		setReplacing(next);
		changed();
	};
	// A single submit after the last editable field. Cancel discards only the replacement.
	const footer = (
		<>
			<ErrorLine text={submitted ? saving.error : undefined} />
			<Stack align="end">
				<Stack direction="row" gap="small" wrap="wrap">
					{replacing === undefined ? null : (
						<Button
							data-ssh-sign-in-cancel
							disabled={busy}
							hierarchy="tertiary"
							onClick={() => {
								returnFocus.current = section.current?.contains(document.activeElement) === true;
								replace(undefined);
							}}
						>
							{t("cancel")}
						</Button>
					)}
					<Button
						data-ssh-save-address={signInOnly ? undefined : ""}
						data-ssh-save-sign-in={signInOnly ? "" : undefined}
						disabled={!canSave}
						pending={saving.pending}
						type="submit"
					>
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</>
	);
	return (
		<Stack align="stretch" data-ssh-settings gap="xxSmall">
			<Stack align="start" gap="xSmall">
				<StatusLines edit={edit} />
				<TestButton
					disabled={checked === undefined || busy || draft === undefined || pins === undefined}
					onTest={() => pressTest(testCall(trusted, "connection"))}
					testing={testing.pending || checking.pending}
				/>
				<DraftLine drafting={drafting} />
				{shown === undefined ? null : (
					<TestPanel
						disabled={pressing}
						onTrust={(keys) =>
							pressTest(async (ctx) => {
								// Only a Trust that runs marks the keys trusted (a press while another is out is busy).
								setTrusted(keys);
								// Never carry an entered or staged replacement across a change of trust.
								if (secret || replacing !== undefined) {
									setReplacing(secret ? freshSignIn(signIn.kind) : undefined);
									await testCall(keys, "hostKey")(ctx);
								} else await testCall(keys, "connection")(ctx);
							})
						}
						machine={thing}
						run={shown}
						workspace={workspace}
					/>
				)}
				<ErrorLine text={latest === "check" ? checking.error : latest === "press" ? testing.error : undefined} />
			</Stack>
			<Form aria-label={t("connectionAndSignIn")} onFormSubmit={save}>
				<Stack align="stretch" gap="xxSmall">
					<Stack align="stretch" data-ssh-connection gap="small">
						<RowHeading>{t("connection")}</RowHeading>
						<AddressFields
							disabled={busy}
							value={typed}
							onChange={(next) => {
								if (next.host !== typed.host || next.port !== typed.port) setTrusted([]);
								setReplacing(undefined);
								setEdited(next);
								changed();
							}}
							onSettled={() => {
								// Once per address: leaving Port for a button after Host checked it starts no second check.
								if (!moved || trusted.length > 0 || busy || settled.current === checked) return;
								settled.current = checked;
								void checking.overlap((ctx) => {
									setLatest("check");
									return testCall([], "hostKey")(ctx);
								});
							}}
						/>
						{moved && trusted.length === 0 ? (
							<Text>{t("scanAgain")}</Text>
						) : needsSecret && !secretReady ? (
							<Text data-ssh-credentials-again>{t("credentialsAgain")}</Text>
						) : null}
						{replacing === undefined ? footer : null}
					</Stack>
					<Stack align="stretch" data-ssh-sign-in-section gap="small" ref={section}>
						<RowHeading>{t("signIn")}</RowHeading>
						{replacing === undefined ? (
							<Stack align="start" gap="xSmall">
								<SignInSummary signIn={signIn} />
								<Replace
									trigger={trigger}
									busy={busy || pins === undefined}
									onManaged={stageManaged}
									onReplacing={replace}
									signIn={signIn}
								/>
							</Stack>
						) : (
							<>
								<SignInFields disabled={busy} onChange={replace} onManaged={stageManaged} value={replacing} />
								{installs ? <Text data-ssh-install-at-test>{t("installAtTest")}</Text> : null}
								{replacing.method === "managed" ? <ErrorLine text={staging.error} /> : null}
								{footer}
							</>
						)}
					</Stack>
				</Stack>
			</Form>
			<Stack align="stretch" data-ssh-host-key gap="xSmall">
				<RowHeading>{t("hostKey")}</RowHeading>
				<HostKeys hold={keys} />
				<div>
					<Button
						data-ssh-check-again
						disabled={busy || draft === undefined || checked === undefined || pins === undefined}
						hierarchy="tertiary"
						onClick={() => pressTest(testCall([], "hostKey"))}
					>
						{t("checkAgain")}
					</Button>
				</div>
			</Stack>
		</Stack>
	);
}

/** Settings' test of the host's own sign-in. */
const SAVED_SIGN_IN = { kind: "saved" } as const;

/** The saved destination a sign-in was entered for, including the remote user. */
function sameAddress(a: SshAddress, b: SshAddress): boolean {
	return a.host === b.host && a.port === b.port && a.user === b.user;
}

/** An address as the fields hold it. */
function draftOf(address: SshAddress): AddressDraft {
	return {
		host: address.host,
		port: address.port === undefined ? "" : String(address.port),
		user: address.user ?? "",
	};
}

/** Test connection: "Testing…" while a test runs. */
function TestButton({
	disabled,
	testing,
	onTest,
}: {
	readonly disabled: boolean;
	readonly testing: boolean;
	readonly onTest: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Button data-ssh-test-run disabled={disabled} hierarchy="secondary" onClick={onTest}>
			{testing ? t("testing") : t("test")}
		</Button>
	);
}

/** Start from the host's method where the person may choose it, else Pi's key, staged at once. */
function Replace({
	trigger,
	signIn,
	busy,
	onReplacing,
	onManaged,
}: {
	readonly signIn: SignInView;
	readonly busy: boolean;
	readonly trigger: RefObject<HTMLButtonElement | null>;
	readonly onReplacing: (next: SignInDraft) => void;
	readonly onManaged: () => void;
}) {
	const { t } = useMessages(messages);
	const methods = useSignInMethods();
	const startReplacing = () => {
		const method = methods.includes(signIn.kind) ? signIn.kind : "managed";
		onReplacing(freshSignIn(method));
		if (method === "managed") onManaged();
	};
	return (
		<Button data-ssh-sign-in-replace ref={trigger} disabled={busy} hierarchy="tertiary" onClick={startReplacing}>
			{signIn.kind === "password" ? t("replacePassword") : t("replaceKey")}
		</Button>
	);
}

/** The part where it is read only: how the host stands, its address, its sign-in and its host key, as words. */
function ReadHost({
	workspace,
	thing,
	edit,
	address,
	signIn,
}: {
	readonly workspace: ThingSettingsProps<typeof SshHost>["workspace"];
	readonly thing: ThingSettingsProps<typeof SshHost>["thing"];
	readonly edit: Editing;
	readonly address: SshAddress;
	readonly signIn: SignInView;
}) {
	const { t } = useMessages(messages);
	const keys = useThing(SshHost, workspace, thing, HOST_KEY);
	return (
		<Stack align="stretch" data-ssh-settings="read" gap="xxSmall">
			<Stack align="start" gap="xSmall">
				<StatusLines edit={edit} />
			</Stack>
			<Stack align="stretch" data-ssh-connection gap="xSmall">
				<RowHeading>{t("connection")}</RowHeading>
				<Text data-ssh-address-host>
					{t("host")}: {address.host}
				</Text>
				{address.port === undefined ? null : (
					<Text>
						{t("port")}: {address.port}
					</Text>
				)}
				{address.user === undefined ? null : (
					<Text>
						{t("user")}: {address.user}
					</Text>
				)}
			</Stack>
			<Stack align="start" data-ssh-sign-in-section gap="small">
				<RowHeading>{t("signIn")}</RowHeading>
				<SignInSummary signIn={signIn} />
			</Stack>
			<Stack align="stretch" data-ssh-host-key gap="xSmall">
				<RowHeading>{t("hostKey")}</RowHeading>
				<HostKeys hold={keys} />
			</Stack>
		</Stack>
	);
}

/** The status line (Ready, or Unavailable with the last problem) and the problem's details. */
function StatusLines({ edit }: { readonly edit: Editing }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const status = useWatch(edit.status);
	const problem = useWatch(edit.problem);
	const failed = status !== "ready" && problem !== null && problem !== undefined ? problem : undefined;
	return (
		<>
			<Text data-ssh-status={status}>
				{t("status")}: {status === "ready" ? t("ready") : t("unavailable")}
				{failed === undefined ? "" : ` · ${text(failed.message)}`}
			</Text>
			{failed === undefined ? null : <Details details={failed.details} />}
		</>
	);
}

/** Edit's trusted fingerprints, also followed by the editor to invalidate stale drafts. */
function HostKeys({ hold }: { readonly hold: Hold<typeof SshHost.contract, typeof HOST_KEY> }) {
	const { t } = useMessages(messages);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <ErrorLine text={hold.why ?? t("draftUnavailable")} />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready": {
			const { rows } = hold.held.data.hostKey;
			if (rows.length === 0) return <Text>{t("noHostKeyYet")}</Text>;
			return rows.map(({ type, fingerprint }) => (
				<Text data-ssh-trusted={fingerprint} key={type}>
					<code>{t("keyFacts", type, fingerprint)}</code>
				</Text>
			));
		}
	}
}

/** What the host-key section reads: Edit's trusted keys. */
const HOST_KEY = ["hostKey"] as const;

/** How the host is signed in to now, in words: never a secret. */
function SignInSummary({ signIn }: { readonly signIn: SignInView }) {
	const { t } = useMessages(messages);
	switch (signIn.kind) {
		case "password":
			return <Text data-ssh-sign-in-now="password">{t("passwordSaved")}</Text>;
		case "managed":
			return (
				<Stack data-ssh-sign-in-now="managed" gap="xSmall">
					<Text>
						{t("signInManaged")} · <code>{signIn.fingerprint}</code>
					</Text>
					<PublicKey publicKey={signIn.publicKey} />
				</Stack>
			);
		case "pasted":
			return (
				<Text data-ssh-sign-in-now="pasted">
					{t("signInPasted")} · <code>{t("keyFacts", signIn.type, signIn.fingerprint)}</code>
				</Text>
			);
		case "system":
			return (
				<Text data-ssh-sign-in-now="system">
					{t("signInSystem")}
					{signIn.identityFile === undefined ? "" : ` · ${signIn.identityFile}`}
				</Text>
			);
	}
}
