// The SSH host's Settings part, for Edit: a status line (Ready, or Unavailable with the last problem) with Test
// connection, then three sections. Connection: Host, Port, User, saved through `setAddress` once something changed (a
// new host or port first passes the host-key check, whose Trust saves the keys with it).
// Sign-in: how the host is signed in to (Pi's key with its public key, a pasted key's type and fingerprint, "Password
// saved", this machine's setup), and Replace: a new sign-in, staged, saved through `setSignIn`. Host key: the trusted
// keys' fingerprints, and Check again. Of tests that overlap, only the one started last shows. Read only (shown from
// above): the status line, the address, the sign-in and the host key as words, nothing to press. A person below Editor
// (Use only) sees none of it: all of it is Edit's. Then, for everyone, what other plugins add to every machine's
// Settings (`MachineSettingsExtras`). One column, desktop and phone alike.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import {
	type Access,
	ErrorLine,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useThing,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { MachineSettingsExtras } from "@earendil-works/p4/v1/web/environments";
import { useMemo, useRef, useState } from "react";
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
 * sign-in being replaced, the acts over them (a test, saving the Connection, saving or staging a sign-in), each its own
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
	const drafting = useHeld(SshDraft, { workspace, machine: thing }, DRAFT);
	const draft = drafting.kind === "ready" ? drafting.held : undefined;
	// One per act, so each says its own: a test (the draft's calls: one out keeps the draft held), saving the
	// Connection, saving or staging a sign-in.
	const testing = useAction(draft);
	// The fields' own check, automatic: an action of its own (`overlap`), so a press (Trust, Test) is never busy behind
	// it; the newest test's ticket decides what shows.
	const checking = useAction(draft);
	const saving = useAction(edit);
	const signing = useAction(edit);
	// One act at a time: each stages the sign-in being replaced, or saves what another tests. A press may overtake the
	// automatic check (`pressing`), nothing else may.
	const pressing = testing.pending || saving.pending || signing.pending;
	const busy = pressing || checking.pending;
	// Which test started last, a press's or the fields' own check: only its refusal shows, so an older one's never
	// masks or outlives it.
	const [latest, setLatest] = useState<"press" | "check">("press");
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
	const changed = () => {
		newest.current++;
		setCurrent(undefined);
	};
	/**
	 * Tests the address typed with `keys` (none: the host's own while its host and port stay): the host key only
	 * (`hostKey`), or the whole connection, with the sign-in being replaced, else the saved one where it may go.
	 */
	const testCall = (keys: readonly string[], scope: "hostKey" | "connection") => async (ctx: Context) => {
		if (draft === undefined || checked === undefined) return;
		const ticket = ++newest.current;
		setCurrent(undefined);
		const prepared =
			scope === "connection" && replacing !== undefined && signInComplete(replacing)
				? await readySignIn(replacing, draft.plain, ctx)
				: undefined;
		// Overtaken (a newer test, a change, a cancel) while its sign-in was staged: never sent, nothing of it kept.
		if (ticket !== newest.current) return;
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
		if (ticket !== newest.current) return;
		setCurrent(prepared === undefined ? { run: started } : { run: started, signIn: prepared.choice });
	};
	/** Runs test `call` on a press (`testing`): the newest test started, so its outcome is the one shown. */
	const pressTest = (call: (ctx: Context) => Promise<void>) =>
		testing.run((ctx) => {
			setLatest("press");
			return call(ctx);
		});
	const saveAddress = () =>
		saving.run(async (ctx) => {
			if (checked === undefined) return;
			const fresh =
				needsSecret && replacing !== undefined && draft !== undefined
					? await readySignIn(replacing, draft.plain, ctx)
					: undefined;
			const withSignIn = fresh === undefined ? {} : { signIn: fresh.choice };
			await edit.setAddress({ address: checked, hostKeys: [...trusted], ...withSignIn }, ctx);
			// Saved: the fields follow the host's address again (frozen while it saved, so nothing newer is lost).
			setEdited(undefined);
			setTrusted([]);
			changed();
			if (fresh !== undefined) setReplacing(undefined);
		});
	const saveSignIn = () =>
		signing.run(async (ctx) => {
			if (draft === undefined || replacing === undefined) return;
			const prepared = await readySignIn(replacing, draft.plain, ctx);
			await edit.setSignIn({ signIn: prepared.choice }, ctx);
			setReplacing(undefined);
			changed();
		});
	const stageManaged = () =>
		signing.run(async (ctx) => {
			if (draft === undefined) return;
			const managed = await draft.plain.stageManagedKey(ctx);
			setReplacing((now) => (now === undefined || now.managed !== undefined ? now : { ...now, managed }));
		});
	const replace = (next: SignInDraft | undefined) => {
		setReplacing(next);
		changed();
	};
	return (
		<Stack data-ssh-settings gap="large">
			<Stack align="start" gap="xSmall">
				<StatusLines edit={edit} />
				<TestButton
					disabled={checked === undefined || busy || draft === undefined}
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
								// A saved secret doesn't go along to a new key: the sign-in comes again with it.
								if (secret && replacing === undefined) setReplacing(freshSignIn(signIn.kind));
								await testCall(keys, "connection")(ctx);
							})
						}
						machine={thing}
						run={shown}
						workspace={workspace}
					/>
				)}
				<ErrorLine text={latest === "check" ? checking.error : testing.error} />
			</Stack>
			<Connection
				canSave={
					(addressChanged || trusted.length > 0) &&
					!(moved && trusted.length === 0) &&
					!(needsSecret && (!secretReady || installs || draft === undefined)) &&
					!busy
				}
				disabled={busy}
				error={saving.error}
				onChange={(next) => {
					if (next.host !== typed.host || next.port !== typed.port) setTrusted([]);
					setEdited(next);
					changed();
				}}
				onSave={saveAddress}
				onSettled={() => {
					// Once per address: leaving Port for a button after Host checked it starts no second check.
					if (!moved || trusted.length > 0 || busy || settled.current === checked) return;
					settled.current = checked;
					void checking.overlap((ctx) => {
						setLatest("check");
						return testCall([], "hostKey")(ctx);
					});
				}}
				secretAgain={needsSecret && !secretReady}
				typed={typed}
			/>
			<SignInSection
				busy={busy}
				error={signing.error}
				installs={installs}
				onManaged={stageManaged}
				onReplacing={replace}
				onSave={saveSignIn}
				replacing={replacing}
				saveable={draft !== undefined}
				signIn={signIn}
				together={needsSecret}
			/>
			<Stack data-ssh-host-key gap="xSmall">
				<HostKeys thing={thing} workspace={workspace} />
				<div>
					<Button
						data-ssh-check-again
						disabled={busy || draft === undefined || checked === undefined}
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

/** The Connection section: the address fields as typed, a line when the sign-in must come again, Save and its refusal. */
function Connection({
	typed,
	secretAgain,
	canSave,
	disabled,
	error,
	onChange,
	onSettled,
	onSave,
}: {
	readonly typed: AddressDraft;
	readonly secretAgain: boolean;
	readonly canSave: boolean;
	readonly disabled: boolean;
	readonly error: string | undefined;
	readonly onChange: (next: AddressDraft) => void;
	readonly onSettled: () => void;
	readonly onSave: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Stack data-ssh-connection gap="small">
			<Heading level={4}>{t("connection")}</Heading>
			<AddressFields disabled={disabled} onChange={onChange} onSettled={onSettled} value={typed} />
			{secretAgain ? <Text data-ssh-credentials-again>{t("credentialsAgain")}</Text> : null}
			<div>
				<Button data-ssh-save-address disabled={!canSave} onClick={onSave}>
					{t("save")}
				</Button>
			</div>
			<ErrorLine text={error} />
		</Stack>
	);
}

/**
 * The Sign-in section: how the host is signed in to with Replace, or the new sign-in's fields (`replacing`) with Save
 * and Cancel, and its refusal. Replace starts from the host's method where the person may choose it, else Pi's key,
 * staged at once. A sign-in saved with the Connection (`together`: a new host, port or key needs it) has no Save of
 * its own; one installing Pi's key with a password (`installs`) saves once a test installed it; Save needs the
 * person's draft (`saveable`).
 */
function SignInSection({
	signIn,
	replacing,
	busy,
	together,
	installs,
	saveable,
	error,
	onReplacing,
	onManaged,
	onSave,
}: {
	readonly signIn: SignInView;
	readonly replacing: SignInDraft | undefined;
	readonly busy: boolean;
	readonly together: boolean;
	readonly installs: boolean;
	readonly saveable: boolean;
	readonly error: string | undefined;
	readonly onReplacing: (next: SignInDraft | undefined) => void;
	readonly onManaged: () => void;
	readonly onSave: () => void;
}) {
	const { t } = useMessages(messages);
	const methods = useSignInMethods();
	const startReplacing = () => {
		const method = methods.includes(signIn.kind) ? signIn.kind : "managed";
		onReplacing(freshSignIn(method));
		if (method === "managed") onManaged();
	};
	return (
		<Stack data-ssh-sign-in-section gap="small">
			<Heading level={4}>{t("signIn")}</Heading>
			{replacing === undefined ? (
				<Stack align="start" gap="xSmall">
					<SignInSummary signIn={signIn} />
					<Button data-ssh-sign-in-replace disabled={busy} hierarchy="tertiary" onClick={startReplacing}>
						{signIn.kind === "password" ? t("replacePassword") : t("replaceKey")}
					</Button>
				</Stack>
			) : (
				<Stack gap="small">
					<SignInFields disabled={busy} onChange={onReplacing} onManaged={onManaged} value={replacing} />
					{installs ? <Text data-ssh-install-at-test>{t("installAtTest")}</Text> : null}
					<Stack direction="row" gap="small" wrap="wrap">
						{together ? null : (
							<Button
								data-ssh-save-sign-in
								disabled={!signInComplete(replacing) || installs || !saveable || busy}
								onClick={onSave}
							>
								{t("save")}
							</Button>
						)}
						<Button
							data-ssh-sign-in-cancel
							disabled={busy}
							hierarchy="tertiary"
							onClick={() => onReplacing(undefined)}
						>
							{t("cancel")}
						</Button>
					</Stack>
				</Stack>
			)}
			<ErrorLine text={error} />
		</Stack>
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
	return (
		<Stack data-ssh-settings="read" gap="large">
			<Stack align="start" gap="xSmall">
				<StatusLines edit={edit} />
			</Stack>
			<Stack data-ssh-connection gap="xSmall">
				<Heading level={4}>{t("connection")}</Heading>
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
				<Heading level={4}>{t("signIn")}</Heading>
				<SignInSummary signIn={signIn} />
			</Stack>
			<Stack data-ssh-host-key gap="xSmall">
				<Heading level={4}>{t("hostKey")}</Heading>
				<HostKeys thing={thing} workspace={workspace} />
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

/**
 * The trusted keys' fingerprints, or that none is trusted yet: Edit's list, held here alone, so a change of the host's
 * other data renders none of it. Rendered only for a person with Edit.
 */
function HostKeys({
	workspace,
	thing,
}: {
	readonly workspace: ThingSettingsProps<typeof SshHost>["workspace"];
	readonly thing: ThingSettingsProps<typeof SshHost>["thing"];
}) {
	const { t } = useMessages(messages);
	const hold = useThing(SshHost, workspace, thing, HOST_KEY);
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
