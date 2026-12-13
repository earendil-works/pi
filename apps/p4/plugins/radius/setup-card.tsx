// Home's Radius card (`RadiusSetup`'s component, `contract.web.ts`): the owner's guided sign-in of this Pi to Radius,
// one step at a time, over the Radius thing in Pi, each step a card headed "Radius" with at most one line of words and
// its buttons. Signed out: what signing in brings, in one line, then the ways to sign in Settings → Radius draws too
// (`sign-in-parts.tsx`: "Use the Radius account “<name>”", Sign in to Radius with the shared sign-in form); Not now
// puts it off on this device to one line, which opens it again. Signed in with remote access off: who it is, and Turn
// on remote access, an explicit choice (Not now puts it off the same way). Signed in with remote access on: one line
// with the Pi's page at Radius (or its status meanwhile). To sign in again, it says why: its session ended, with the
// row opening the Radius account, where it signs in again; otherwise with a fresh sign-in (and, when the account signs
// in to another Radius account now, using it as it is now; never after Radius changed for this Pi) and Settings →
// Radius. For Pi's owner only: anyone else gets nothing. Elanor's parts and tokens, one column at both widths.

import { Button, ButtonLink, Card, Heading, Link, Notice, Stack, Text } from "@earendil-works/elanor-react";
import { type IdOf, idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ErrorLine,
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
import { type AccountState, RadiusAccount, type RemoteStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import { SETTINGS } from "./own.ts";
import styles from "./setup.module.css";
import { useLater } from "./setup-later.ts";
import { FreshSignIn, OpenAccountRow, SignInChoices } from "./sign-in-parts.tsx";

/** The card, for Pi's owner; nothing for anyone else or while Pi loads. */
export function RadiusSetupCard() {
	const me = useMe();
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const pi = info?.present === true ? info.workspace : undefined;
	if (pi === undefined || me?.kind !== "person" || !me.owner) return null;
	return <InPi pi={pi} />;
}

/** What the card reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** The card over the Radius thing in Pi `pi`, once listed. */
function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { kind: RadiusAccount });
	const rows = listed.kind === "ready" ? listed.rows : [];
	const thing = rows.map((row) => idOf(RadiusAccount, row)).find((id) => id !== undefined);
	return thing === undefined ? null : <Steps pi={pi} thing={thing} />;
}

/** The Radius thing's hold reads no member: what the card shows is Manage's, watched through it. */
const NO_READ = [] as const;

/** The step the sign-in, the switch and the steps put off on this device ask for (see the file's head). */
function Steps({ pi, thing }: { readonly pi: WorkspaceId; readonly thing: IdOf<typeof RadiusAccount> }) {
	const hold = useThing(RadiusAccount, pi, thing, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const manage = held?.can.manage;
	const account = useWatch(manage?.account);
	const remote = useWatch(manage?.remote);
	const status = useWatch(manage?.remoteStatus);
	const [signInLater, setSignInLater] = useLater("signIn");
	const [remoteLater, setRemoteLater] = useLater("remote");
	const links = useLinks();
	if (
		held === undefined ||
		manage === undefined ||
		account === undefined ||
		remote === undefined ||
		status === undefined
	)
		return null;
	const settings = links.href({ kind: "thing", workspace: pi, thing }, SETTINGS);
	switch (account.status) {
		case "signedOut":
			return signInLater ? (
				<Later onOpen={() => setSignInLater(false)} step="sign-in-later" />
			) : (
				<SignIn held={held} last={account.last} manage={manage} onLater={() => setSignInLater(true)} pi={pi} />
			);
		case "signInAgain":
			return <SignInAgain account={account} held={held} manage={manage} pi={pi} settings={settings} />;
		case "signedIn":
			if (!remote) {
				return remoteLater ? (
					<Later onOpen={() => setRemoteLater(false)} step="remote-later" />
				) : (
					<Remote account={account} held={held} manage={manage} onLater={() => setRemoteLater(true)} />
				);
			}
			return <Reachable settings={settings} status={status} />;
	}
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

/** Signed out: what signing in brings, in one line, the ways to sign in, and Not now beside Sign in to Radius. */
function SignIn({
	held,
	manage,
	pi,
	last,
	onLater,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly pi: WorkspaceId;
	readonly last: Extract<AccountState, { readonly status: "signedOut" }>["last"];
	readonly onLater: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<StepCard step="sign-in" text={t("setupWhy")} title={t("setupTitle")}>
			<SignInChoices
				held={held}
				last={last}
				manage={manage}
				press="button"
				secondary={
					<Button data-radius-later="" hierarchy="tertiary" onClick={onLater}>
						{t("notNow")}
					</Button>
				}
				workspace={pi}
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
				<Button data-radius-later="" hierarchy="tertiary" onClick={onLater}>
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
function Reachable({ status, settings }: { readonly status: RemoteStatus; readonly settings: string }) {
	const { t } = useMessages(messages);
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

/**
 * To sign in again: says why; its session ended, the row opening the Radius account, where it signs in again;
 * otherwise a fresh sign-in (with the account as it is now, when it signs in to another Radius account) and Settings →
 * Radius.
 */
function SignInAgain({
	account,
	held,
	manage,
	pi,
	settings,
}: {
	readonly account: Extract<AccountState, { readonly status: "signInAgain" }>;
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly pi: WorkspaceId;
	/** The link to Settings → Radius. */
	readonly settings: string;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { why } = account;
	const asNow = (
		<ActionRow
			data={{ "data-radius-use-as-now": "" }}
			disabled={action.pending}
			key="as-now"
			label={t("useAsNow")}
			onChoose={() => action.run((ctx) => manage.signInWith({ provider: account.provider }, ctx))}
		/>
	);
	const toSettings = (
		<ActionRow data={{ "data-radius-open-settings": "" }} href={settings} key="settings" label={t("openSettings")} />
	);
	return (
		<StepCard step={`sign-in-again-${why}`} title={t("setupTitle")}>
			<Notice.Root live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>{t(why)}</Notice.Title>
			</Notice.Root>
			{why === "sessionEnded" ? (
				<RowList>
					<OpenAccountRow provider={account.provider} workspace={pi} />
				</RowList>
			) : (
				<FreshSignIn
					action={action}
					manage={manage}
					press="button"
					// The account as it is now only for another Radius account behind it (as Settings → Radius).
					rows={why === "otherAccount" ? [asNow, toSettings] : [toSettings]}
				/>
			)}
		</StepCard>
	);
}
