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
import {
	type Access,
	type Held,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { MachineSettingsExtras } from "@earendil-works/p4/v1/web/environments";
import { useRef, useState } from "react";
import { type AddressDraft, AddressFields, addressOf } from "./address-fields.tsx";
import type { SignInView, SshAddress, SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshDraft, type TestArgs } from "./own.ts";
import { freshSignIn, PublicKey, readySignIn, SignInFields, signInComplete } from "./sign-in-fields.tsx";
import { Details, TestPanel } from "./test-panel.tsx";

/** The host as Edit gives it. */
type Editing = Access<typeof SshHost.contract, "edit">;

/** The Settings part: see the file's head. */
export function SshHostSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof SshHost>) {
	const edit = held.can.edit;
	const address = useWatch(edit?.address);
	const signIn = useWatch(edit?.signIn);
	const hostKey = useWatch(edit?.hostKey);
	const editable = edit !== undefined && address !== undefined && signIn !== undefined && hostKey !== undefined;
	return (
		<>
			{!editable ? null : readOnly ? (
				<ReadHost address={address} edit={edit} hostKey={hostKey} signIn={signIn} />
			) : (
				<HostSettings
					address={address}
					edit={edit}
					held={held}
					hostKey={hostKey}
					signIn={signIn}
					thing={thing}
					workspace={workspace}
				/>
			)}
			<MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />
		</>
	);
}

/** The part for a held host with Edit. */
function HostSettings({
	workspace,
	thing,
	held,
	edit,
	address,
	signIn,
	hostKey,
}: {
	readonly workspace: ThingSettingsProps<typeof SshHost>["workspace"];
	readonly thing: ThingSettingsProps<typeof SshHost>["thing"];
	readonly held: Held<typeof SshHost.contract>;
	readonly edit: Editing;
	readonly address: SshAddress;
	readonly signIn: SignInView;
	readonly hostKey: readonly HostKey[];
}) {
	const { t } = useMessages(messages);
	const drafting = useHeld(SshDraft, { workspace }, RUN);
	const draft = drafting.kind === "ready" ? drafting.held : undefined;
	const run = draft?.data.run;
	const action = useAction(held);
	const saved: AddressDraft = {
		host: address.host,
		port: address.port === undefined ? "" : String(address.port),
		user: address.user ?? "",
	};
	const [typed, setTyped] = useState<AddressDraft>(saved);
	const [trusted, setTrusted] = useState<readonly string[]>([]);
	const [replacing, setReplacing] = useState<ReturnType<typeof freshSignIn> | undefined>(undefined);
	const [current, setCurrent] = useState<string | undefined>(undefined);
	// Taken by each test the part starts: only the newest may become current. Tests overlap (the fields' own check,
	// Test, Trust on an earlier run's panel) and their answers may come in any order: an older one landing last would
	// leave the panel on a run the server already replaced.
	const newest = useRef(0);
	const shown = run !== null && run !== undefined && run.run === current ? run : undefined;
	const checked = addressOf(typed);
	const moved = checked !== undefined && (checked.host !== address.host || checked.port !== address.port);
	const addressChanged = checked !== undefined && (moved || (checked.user ?? "") !== (address.user ?? ""));
	// A saved password or pasted key never goes to a new destination: a new host, port or key needs it again.
	const needsSecret = (moved || trusted.length > 0) && (signIn.kind === "password" || signIn.kind === "pasted");
	const secretReady = replacing !== undefined && signInComplete(replacing);
	const test = (keys: readonly string[]) =>
		action.run(async (ctx) => {
			if (draft === undefined || checked === undefined) return;
			const ticket = ++newest.current;
			const prepared =
				replacing !== undefined && signInComplete(replacing)
					? await readySignIn(replacing, draft.plain, ctx)
					: undefined;
			// Overtaken while its sign-in was staged: never sent, so the server's last test stays the newest one's.
			if (ticket !== newest.current) return;
			if (prepared !== undefined) setReplacing(prepared.draft);
			// The saved sign-in only at its own destination; else the host key only, until a new sign-in is entered.
			const saved = (moved || keys.length > 0) && (signIn.kind === "password" || signIn.kind === "pasted");
			const choice = prepared?.choice ?? (saved ? undefined : { kind: "saved" as const });
			const args: TestArgs = {
				machine: thing,
				address: checked,
				hostKeys: [...keys],
				...(choice === undefined ? {} : { signIn: choice }),
				...(prepared?.install === undefined ? {} : { install: prepared.install }),
			};
			const started = await draft.plain.test(args, ctx);
			if (ticket === newest.current) setCurrent(started);
		});
	const saveAddress = () =>
		action.run(async (ctx) => {
			if (checked === undefined || draft === undefined) return;
			const fresh =
				needsSecret && replacing !== undefined ? await readySignIn(replacing, draft.plain, ctx) : undefined;
			const withSignIn = fresh === undefined ? {} : { signIn: fresh.choice };
			await edit.setAddress({ address: checked, hostKeys: [...trusted], ...withSignIn }, ctx);
			setTrusted([]);
			if (fresh !== undefined) setReplacing(undefined);
		});
	const saveSignIn = () =>
		action.run(async (ctx) => {
			if (draft === undefined || replacing === undefined) return;
			const prepared = await readySignIn(replacing, draft.plain, ctx);
			await edit.setSignIn({ signIn: prepared.choice }, ctx);
			setReplacing(undefined);
		});
	const stageManaged = () =>
		action.run(async (ctx) => {
			if (draft === undefined) return;
			const managed = await draft.plain.stageManagedKey(ctx);
			setReplacing((now) => (now === undefined ? now : { ...now, managed }));
		});
	return (
		<Stack data-ssh-settings gap="large">
			<Stack align="start" gap="xSmall">
				<StatusLines edit={edit} />
				<Button
					data-ssh-test-run
					disabled={checked === undefined || action.pending || draft === undefined}
					hierarchy="secondary"
					onClick={() => test(trusted)}
				>
					{action.pending ? t("testing") : t("test")}
				</Button>
				{shown === undefined ? null : (
					<TestPanel
						onTrust={(keys) => {
							setTrusted(keys);
							// A saved secret doesn't go along to a new key: the sign-in comes again with it.
							if ((signIn.kind === "password" || signIn.kind === "pasted") && replacing === undefined)
								setReplacing(freshSignIn(signIn.kind));
							test(keys);
						}}
						run={shown}
					/>
				)}
			</Stack>
			<Stack data-ssh-connection gap="small">
				<Heading level={4}>{t("connection")}</Heading>
				<AddressFields
					onChange={(next) => {
						if (next.host !== typed.host || next.port !== typed.port) setTrusted([]);
						setTyped(next);
					}}
					onSettled={() => {
						if (moved && trusted.length === 0) test([]);
					}}
					value={typed}
				/>
				{needsSecret && !secretReady ? <Text data-ssh-credentials-again>{t("credentialsAgain")}</Text> : null}
				<div>
					<Button
						data-ssh-save-address
						disabled={
							!(addressChanged || trusted.length > 0) ||
							(moved && trusted.length === 0) ||
							(needsSecret && !secretReady) ||
							action.pending
						}
						onClick={saveAddress}
					>
						{t("save")}
					</Button>
				</div>
			</Stack>
			<Stack data-ssh-sign-in-section gap="small">
				<Heading level={4}>{t("signIn")}</Heading>
				{replacing === undefined ? (
					<Stack align="start" gap="xSmall">
						<SignInSummary signIn={signIn} />
						<Button
							data-ssh-sign-in-replace
							hierarchy="tertiary"
							onClick={() => setReplacing(freshSignIn(signIn.kind))}
						>
							{signIn.kind === "password" ? t("replacePassword") : t("replaceKey")}
						</Button>
					</Stack>
				) : (
					<Stack gap="small">
						<SignInFields onChange={setReplacing} onManaged={stageManaged} value={replacing} />
						<Stack direction="row" gap="small" wrap="wrap">
							<Button
								data-ssh-save-sign-in
								disabled={!signInComplete(replacing) || action.pending}
								onClick={saveSignIn}
							>
								{t("save")}
							</Button>
							<Button data-ssh-sign-in-cancel hierarchy="tertiary" onClick={() => setReplacing(undefined)}>
								{t("cancel")}
							</Button>
						</Stack>
					</Stack>
				)}
			</Stack>
			<Stack data-ssh-host-key gap="xSmall">
				<HostKeyLines hostKey={hostKey} />
				<div>
					<Button data-ssh-check-again disabled={action.pending} hierarchy="tertiary" onClick={() => test([])}>
						{t("checkAgain")}
					</Button>
				</div>
			</Stack>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** What the person's test draft is read for: their last test's run. */
const RUN = ["run"] as const;

/** The part where it is read only: how the host stands, its address, its sign-in and its host key, as words. */
function ReadHost({
	edit,
	address,
	signIn,
	hostKey,
}: {
	readonly edit: Editing;
	readonly address: SshAddress;
	readonly signIn: SignInView;
	readonly hostKey: readonly HostKey[];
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
				<HostKeyLines hostKey={hostKey} />
			</Stack>
		</Stack>
	);
}

/** A trusted host key: its type and fingerprint. */
type HostKey = { readonly type: string; readonly fingerprint: string };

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

/** The trusted keys' fingerprints, or that none is trusted yet. */
function HostKeyLines({ hostKey }: { readonly hostKey: readonly HostKey[] }) {
	const { t } = useMessages(messages);
	if (hostKey.length === 0) return <Text>{t("noHostKeyYet")}</Text>;
	return hostKey.map(({ type, fingerprint }) => (
		<Text data-ssh-trusted={fingerprint} key={fingerprint}>
			<code>{t("keyFacts", type, fingerprint)}</code>
		</Text>
	));
}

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
