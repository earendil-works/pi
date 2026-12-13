// The Radius thing's Settings part, for Manage: the Pi's Radius sign-in, and while signed in the owner's machines at
// Radius (`account-machines.tsx`). As rows under "Sign-in", one column on a phone and a desktop alike. Read only (shown
// from above), it shows the same state as anyone but an owner reads it, with nothing to press and no "only an owner"
// lines: the sign-in, the gateway, the switches drawn disabled, the machines without Add. Signed out: what the sign-in is for, why the last attempt failed, and Sign in (an owner's;
// anyone else is told so). Signing in: for an owner the code with its copy button, the link to Radius, how long the
// code lasts, and Cancel; anyone else reads that an owner is signing in. Signed in: who and which organization, the
// gateway, and Sign out (an owner's, asked first in the one confirm: Radius machines and Radius models stop); then the
// switches adding Radius models and tools to Pi (`account-switches.tsx`), the registration with Radius and its link
// (`account-remote.tsx`) and the machines. Refused by Radius: the same
// with Sign in again, no machines.

import { CopyButton, InlineCode, Link, Notice } from "@earendil-works/elanor-react";
import { formatTime } from "@earendil-works/p4/v1";
import {
	type Access,
	ActionRow,
	ConfirmSheet,
	ErrorLine,
	type Held,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMe,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { AccountMachines } from "./account-machines.tsx";
import { AccountRemote } from "./account-remote.tsx";
import { AccountModels, AccountTools } from "./account-switches.tsx";
import type { AccountState, RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProblemNotice } from "./problem-notice.tsx";
import styles from "./settings.module.css";

/** The Radius thing as Manage gives it. */
export type Managed = Access<typeof RadiusAccount.contract, "manage">;

/** The Radius thing as the Settings part holds it: what its calls act on. */
export type HeldAccount = Held<typeof RadiusAccount.contract>;

/** The Settings part: see the file's head. */
export function RadiusAccountSettings({ held, readOnly }: ThingSettingsProps<typeof RadiusAccount>) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const account = useWatch(manage?.account);
	const me = useMe();
	// Signing in, Cancel and Sign out are an owner's, and nobody's where the part is read only.
	const owner = !readOnly && me?.kind === "person" && me.owner;
	if (manage === undefined || account === undefined) return null;
	return (
		<div className={styles.part} data-radius-account={account.status}>
			<RowHeading>{t("signInHeading")}</RowHeading>
			<SignIn account={account} held={held} manage={manage} owner={owner} readOnly={readOnly} />
			{account.status === "signedIn" ? (
				<>
					<AccountModels held={held} manage={manage} owner={owner} />
					<AccountTools held={held} manage={manage} owner={owner} />
					<AccountRemote held={held} manage={manage} owner={owner} />
					<AccountMachines held={held} manage={manage} owner={owner} />
				</>
			) : null}
		</div>
	);
}

/** The sign-in's rows for `account`, with the owner's buttons and Sign out's confirm (`readOnly`: see the file's head). */
function SignIn({
	account,
	held,
	manage,
	owner,
	readOnly,
}: {
	readonly account: AccountState;
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly owner: boolean;
	readonly readOnly: boolean;
}) {
	const action = useAction(held);
	const { t } = useMessages(messages);
	// Out of the rows: the confirm stays drawn while signing out turns them to the signed-out ones, until it closes.
	const [confirming, setConfirming] = useState(false);
	return (
		<>
			<Rows
				account={account}
				onCancel={() => action.run((ctx) => manage.cancel({}, ctx))}
				onSignIn={() => action.run((ctx) => manage.signIn({}, ctx))}
				onSignOut={() => setConfirming(true)}
				owner={owner}
				pending={action.pending}
				readOnly={readOnly}
			/>
			<ErrorLine text={action.error} />
			{confirming ? (
				<ConfirmSheet
					act={t("signOutConfirm")}
					data={{ "data-radius-sign-out-confirm": "" }}
					onClose={() => setConfirming(false)}
					onConfirm={(ctx) => manage.signOut({}, ctx)}
					text={t("signOutHint")}
					title={t("signOutTitle")}
				/>
			) : null}
		</>
	);
}

/** What `account` shows; the buttons only for an owner, "only an owner" only where the part isn't read only. */
function Rows({
	account,
	owner,
	readOnly,
	pending,
	onSignIn,
	onCancel,
	onSignOut,
}: {
	readonly account: AccountState;
	readonly owner: boolean;
	readonly readOnly: boolean;
	readonly pending: boolean;
	readonly onSignIn: () => void;
	readonly onCancel: () => void;
	readonly onSignOut: () => void;
}) {
	const { t } = useMessages(messages);
	const signIn = (label: string) =>
		owner ? (
			<ActionRow data={{ "data-radius-sign-in": "" }} disabled={pending} label={label} onChoose={onSignIn} />
		) : null;
	const ownerOnly =
		owner || readOnly ? null : <RowNote data={{ "data-radius-owner-only": "" }}>{t("ownerOnly")}</RowNote>;
	switch (account.status) {
		case "signedOut":
			return (
				<>
					<RowNote>{t("signedOut")}</RowNote>
					{account.problem === null ? null : <ProblemNotice problem={account.problem} />}
					{owner ? <RowList>{signIn(t("signIn"))}</RowList> : ownerOnly}
				</>
			);
		case "signingIn":
			// Read only, the code isn't offered: approving it signs the Pi in.
			if (readOnly || account.code === null || account.uri === null) {
				return <RowNote data={{ "data-radius-owner-signing-in": "" }}>{t("ownerSigningIn")}</RowNote>;
			}
			return (
				<>
					<RowNote>{t("codeHint", formatTime(account.expiresAt))}</RowNote>
					<RowList>
						<ValueRow
							control={
								<span className={styles.end}>
									<InlineCode data-radius-code="">{account.code}</InlineCode>
									<CopyButton aria-label={t("copyCode")} copiedLabel={t("copied")} value={account.code} />
								</span>
							}
							label={t("code")}
						/>
						<ValueRow
							control={
								<Link data-radius-verify="" href={account.uri} rel="noopener noreferrer" target="_blank">
									{t("openRadius")}
								</Link>
							}
							label={t("approveAt")}
						/>
						{owner ? (
							<ActionRow
								data={{ "data-radius-cancel": "" }}
								disabled={pending}
								label={t("cancel")}
								onChoose={onCancel}
							/>
						) : null}
					</RowList>
				</>
			);
		case "signedIn":
		case "signInAgain":
			return (
				<>
					{account.status === "signInAgain" ? (
						<Notice.Root live={false} semantic="warning">
							<Notice.Icon />
							<Notice.Title>{t("signInAgainLine")}</Notice.Title>
						</Notice.Root>
					) : null}
					<RowList>
						<ValueRow
							label={t("signedInAs")}
							value={<span data-radius-signed-in="">{t("userIn", account.user, account.organization)}</span>}
						/>
						<ValueRow label={t("gateway")} value={account.gateway} />
						{account.status === "signInAgain" ? signIn(t("signInAgain")) : null}
						{owner ? (
							<ActionRow
								danger
								data={{ "data-radius-sign-out": "" }}
								label={t("signOut")}
								onChoose={onSignOut}
							/>
						) : null}
					</RowList>
					{account.status === "signInAgain" ? ownerOnly : null}
				</>
			);
	}
}
