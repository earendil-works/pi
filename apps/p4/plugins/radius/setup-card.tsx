// Home's Radius card for the owner: sign this Pi in, then offer remote access, then show its page at Radius.
// Each step can wait until later on this device, though not while its act is under way. A sign-in that needs renewing
// says why and offers the same sign-in form as Global → Radius. A read the card needs that fails (Pi's info, the Radius
// thing's listing or hold) says why on the card, to the owner only. The card reads the sign-in (`account`) through its
// hold; only the signed-in step watches remote access, and only its last step the link's status.

import { Button, ButtonLink, Card, Heading, Link, Notice, Stack, Text } from "@earendil-works/elanor-react";
import { type IdOf, idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ErrorLine,
	type Held,
	RowList,
	useAction,
	useLinks,
	useMe,
	useMessages,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { STATUS } from "./account-remote.tsx";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import { type AccountState, RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import { SETTINGS } from "./own.ts";
import styles from "./setup.module.css";
import { useLater } from "./setup-later.ts";
import { RadiusSignIn } from "./sign-in-parts.tsx";

/** The card, for Pi's owner; nothing for anyone else or while Pi loads, why when its read failed. */
export function RadiusSetupCard() {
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
			return info.present ? <InPi pi={info.workspace} /> : null;
		}
	}
}

/** What the card reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** The card saying why a read it needs failed (`error`). */
function Failed({ error }: { readonly error: unknown }) {
	const { t } = useMessages(messages);
	return (
		<StepCard step="failed" title={t("setupTitle")}>
			<ErrorLine failure={error} />
		</StepCard>
	);
}

/** The card over the Radius thing in Pi `pi`, once listed; why when its listing failed. */
function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { kind: RadiusAccount });
	switch (listed.kind) {
		case "loading":
		case "denied":
			return null;
		case "failed":
			return <Failed error={listed.error} />;
		case "ready": {
			const thing = listed.rows.map((row) => idOf(RadiusAccount, row)).find((id) => id !== undefined);
			return thing === undefined ? null : <Holding pi={pi} thing={thing} />;
		}
	}
}

/** What the card reads of the Radius thing: the Pi's sign-in (Manage's). */
const ACCOUNT = ["account"] as const;

/** The Radius thing `thing` in Pi `pi`, held: its steps; why when its hold failed; nothing without Manage. */
function Holding({ pi, thing }: { readonly pi: WorkspaceId; readonly thing: IdOf<typeof RadiusAccount> }) {
	const hold = useThing(RadiusAccount, pi, thing, ACCOUNT);
	switch (hold.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <Failed error={hold.error} />;
		case "ready": {
			const manage = hold.held.can.manage;
			return manage === undefined ? null : <Steps held={hold.held} manage={manage} pi={pi} thing={thing} />;
		}
	}
}

/** The step the sign-in, the switch and the steps put off on this device ask for (see the file's head). */
function Steps({
	pi,
	thing,
	held,
	manage,
}: {
	readonly pi: WorkspaceId;
	readonly thing: IdOf<typeof RadiusAccount>;
	readonly held: Held<typeof RadiusAccount.contract, typeof ACCOUNT>;
	readonly manage: Managed;
}) {
	const { account } = held.data;
	const [signInLater, setSignInLater] = useLater("signIn");
	const links = useLinks();
	const settings = links.href({ kind: "thing", workspace: pi, thing }, SETTINGS);
	switch (account.status) {
		case "signedOut":
			return signInLater ? (
				<Later onOpen={() => setSignInLater(false)} step="sign-in-later" />
			) : (
				<SignIn held={held} manage={manage} onLater={() => setSignInLater(true)} />
			);
		case "signInAgain":
			return <SignInAgain account={account} held={held} manage={manage} settings={settings} />;
		case "signedIn":
			return <SignedIn account={account} held={held} manage={manage} settings={settings} />;
	}
}

/** Signed in: remote access to turn on (or put off), or, once on, the Pi's page at Radius. */
function SignedIn({
	account,
	held,
	manage,
	settings,
}: {
	readonly account: Extract<AccountState, { readonly status: "signedIn" }>;
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly settings: string;
}) {
	const remote = useWatch(manage.remote);
	const [remoteLater, setRemoteLater] = useLater("remote");
	if (remote === undefined) return null;
	if (remote) return <Reachable manage={manage} settings={settings} />;
	return remoteLater ? (
		<Later onOpen={() => setRemoteLater(false)} step="remote-later" />
	) : (
		<Remote account={account} held={held} manage={manage} onLater={() => setRemoteLater(true)} />
	);
}

/** The card's frame: its step as a test hook, a heading and what it says, then its parts. */
function StepCard({
	step,
	title,
	text,
	children,
}: {
	readonly step: string;
	readonly title: string;
	readonly text?: string;
	readonly children?: ReactNode;
}) {
	return (
		<Card data-radius-setup={step}>
			<Stack gap="medium">
				<Stack gap="small">
					<Heading level={2} size={4}>
						{title}
					</Heading>
					{text === undefined ? null : <Text>{text}</Text>}
				</Stack>
				{children}
			</Stack>
		</Card>
	);
}

/** What signing in brings, and Not now beside Sign in to Radius. */
function SignIn({
	held,
	manage,
	onLater,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly onLater: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<StepCard step="sign-in" text={t("setupWhy")} title={t("setupTitle")}>
			<RadiusSignIn
				held={held}
				manage={manage}
				press="button"
				secondary={
					<Button data-radius-later="" hierarchy="tertiary" onClick={onLater}>
						{t("notNow")}
					</Button>
				}
			/>
		</StepCard>
	);
}

/** A step put off on this device: one line, and the button that opens it again. */
function Later({ step, onOpen }: { readonly step: "sign-in-later" | "remote-later"; readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Card data-radius-setup={step}>
			<div className={styles.line}>
				<Text>{t(step === "sign-in-later" ? "laterSignInLine" : "laterRemoteLine")}</Text>
				<Button data-radius-open-step="" hierarchy="secondary" onClick={onOpen}>
					{t(step === "sign-in-later" ? "signIn" : "laterRemoteOpen")}
				</Button>
			</div>
		</Card>
	);
}

/** Signed in, remote access off: who it is, and Turn on remote access, an explicit choice, beside Not now. */
function Remote({
	account,
	held,
	manage,
	onLater,
}: {
	readonly account: Extract<AccountState, { readonly status: "signedIn" }>;
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly onLater: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	return (
		<StepCard step="remote" text={t("signedInLine", account.user, account.organization)} title={t("setupTitle")}>
			<Stack align="center" direction="row" gap="small">
				<Button
					data-radius-remote=""
					disabled={action.pending}
					onClick={() => action.run((ctx) => manage.setRemote({ on: true }, ctx))}
				>
					{t("turnOnRemote")}
				</Button>
				{/* Put off only once the turn-on answered: unmounted meanwhile, its refusal would show nowhere. */}
				<Button data-radius-later="" disabled={action.pending} hierarchy="tertiary" onClick={onLater}>
					{t("notNow")}
				</Button>
			</Stack>
			<ErrorLine text={action.error} />
		</StepCard>
	);
}

/**
 * Signed in with remote access on: one line with the Pi's page at Radius, or its status meanwhile, a link to Settings →
 * Radius (`settings`).
 */
function Reachable({ manage, settings }: { readonly manage: Managed; readonly settings: string }) {
	const { t } = useMessages(messages);
	const status = useWatch(manage.remoteStatus);
	if (status === undefined) return null;
	return (
		<Card data-radius-setup="on">
			<div className={styles.line}>
				<Text>{t("reachableLine")}</Text>
				{status.status === "online" && status.url !== null ? (
					<Link data-radius-setup-link="" href={status.url} rel="noopener noreferrer" target="_blank">
						{t("remoteOpen")}
					</Link>
				) : (
					<ButtonLink data-radius-open-settings="" hierarchy="tertiary" href={settings}>
						{t(STATUS[status.status])}
					</ButtonLink>
				)}
			</div>
		</Card>
	);
}

/** Renew the Pi's sign-in here, or open its settings. */
function SignInAgain({
	account,
	held,
	manage,
	settings,
}: {
	readonly account: Extract<AccountState, { readonly status: "signInAgain" }>;
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly settings: string;
}) {
	const { t } = useMessages(messages);
	return (
		<StepCard step={`sign-in-again-${account.why}`} title={t("setupTitle")}>
			<Notice.Root live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>{t(account.why)}</Notice.Title>
			</Notice.Root>
			<RadiusSignIn held={held} manage={manage} press="button" />
			<RowList>
				<ActionRow data={{ "data-radius-open-settings": "" }} href={settings} label={t("openSettings")} />
			</RowList>
		</StepCard>
	);
}
