// Settings → Radius, the Radius thing's Settings part, for Manage: the Pi's sign-in to Radius, and while signed in the
// switch adding Radius tools to Pi (`account-switches.tsx`), remote access and its status (`account-remote.tsx`) and
// the owner's machines at Radius (`account-machines.tsx`). As rows under "Your Radius account", one column on a phone
// and a desktop alike. Read only (shown from above), it shows the same state as anyone but an owner reads it, with
// nothing to press and no "only the owner" lines. Signed out: what signing in is for; for an owner "Use the Radius
// account “<name>”" for each OAuth Radius account in Pi they manage (the one last signed in with first), and Sign in to
// Radius, which opens the shared sign-in form of a Radius account, its finished sign-in signing the Pi in at once
// (`sign-in-parts.tsx`, which Home's Radius card draws too); anyone else is told only the owner signs it in. Signed in:
// who and which organization, the gateway, the Radius account (its Settings open from here), and Sign out of Radius (an
// owner's, asked first in the one confirm: Radius machines, tools and remote access stop; the account stays). To sign
// in again: it says why; its session ended, the account's Settings are where it signs in again; otherwise an owner
// signs in afresh (or, when the account signs in to another Radius account now, uses it as it is now; never after
// Radius changed for this Pi, where only a fresh sign-in goes to the Radius it uses).

import { Notice } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	type Access,
	ActionRow,
	ConfirmSheet,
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
import { AccountTools } from "./account-switches.tsx";
import type { AccountState, RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";
import { FreshSignIn, OpenAccountRow, SignInChoices } from "./sign-in-parts.tsx";

/** The Radius thing as Manage gives it (its Settings parts' and Home's card's). */
export type Managed = Access<typeof RadiusAccount.contract, "manage">;

/** The Radius thing as a part holds it: what its calls act on. */
export type HeldAccount = Held<typeof RadiusAccount.contract>;

/** The Settings part: see the file's head. */
export function RadiusAccountSettings({ workspace, held, readOnly }: ThingSettingsProps<typeof RadiusAccount>) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const account = useWatch(manage?.account);
	const me = useMe();
	// Signing in, using an account and signing out are an owner's, and nobody's where the part is read only.
	const owner = !readOnly && me?.kind === "person" && me.owner;
	if (manage === undefined || account === undefined) return null;
	// What uses the sign-in works while its account's session ended (until its token is refused).
	const inUse = account.status === "signedIn" || (account.status === "signInAgain" && account.why === "sessionEnded");
	return (
		<div className={styles.part} data-radius-account={account.status}>
			<RowHeading>{t("accountHeading")}</RowHeading>
			<AccountRows
				account={account}
				held={held}
				manage={manage}
				owner={owner}
				readOnly={readOnly}
				workspace={workspace}
			/>
			{inUse ? (
				<>
					<AccountTools held={held} manage={manage} owner={owner} />
					<AccountRemote held={held} manage={manage} owner={owner} />
					<AccountMachines held={held} manage={manage} owner={owner} />
				</>
			) : null}
		</div>
	);
}

/** What a part of the sign-in's rows takes: the sign-in, the Radius thing, where it is shown, who reads it. */
type RowsProps = {
	readonly account: AccountState;
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly workspace: WorkspaceId;
	readonly owner: boolean;
	readonly readOnly: boolean;
};

/** The sign-in's rows for its state (see the file's head). */
function AccountRows(props: RowsProps) {
	const { t } = useMessages(messages);
	const { account, owner, readOnly } = props;
	if (account.status === "signedOut") {
		return (
			<>
				<RowNote>{t("signedOutHint")}</RowNote>
				{owner ? (
					<SignInChoices
						held={props.held}
						last={account.last}
						manage={props.manage}
						press="row"
						workspace={props.workspace}
					/>
				) : readOnly ? null : (
					<RowNote data={{ "data-radius-owner-only": "" }}>{t("ownerOnly")}</RowNote>
				)}
			</>
		);
	}
	return <SignedIn {...props} account={account} />;
}

/** The rows while signed in, or to sign in again (see the file's head). */
function SignedIn({
	account,
	held,
	manage,
	workspace,
	owner,
}: RowsProps & { readonly account: Exclude<AccountState, { readonly status: "signedOut" }> }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	// Out of the rows: the confirm stays drawn while signing out turns them to the signed-out ones, until it closes.
	const [confirming, setConfirming] = useState(false);
	const why = account.status === "signInAgain" ? account.why : undefined;
	return (
		<>
			{why === undefined ? null : (
				<Notice.Root data-radius-sign-in-again={why} live={false} semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t(why)}</Notice.Title>
				</Notice.Root>
			)}
			<RowList>
				<ValueRow
					label={t("signedInAs")}
					value={<span data-radius-signed-in="">{t("userIn", account.user, account.organization)}</span>}
				/>
				<ValueRow label={t("gateway")} value={account.gateway} />
				<OpenAccountRow provider={account.provider} workspace={workspace} />
			</RowList>
			{owner && why !== undefined && why !== "sessionEnded" ? (
				<FreshSignIn
					action={action}
					manage={manage}
					press="row"
					rows={
						// The account as it is now only when it signs in to another Radius account now: after another
						// gateway only a fresh sign-in reaches the Radius this Pi uses now.
						why === "otherAccount"
							? [
									<ActionRow
										data={{ "data-radius-use-as-now": "" }}
										disabled={action.pending}
										key="as-now"
										label={t("useAsNow")}
										onChoose={() =>
											action.run((ctx) => manage.signInWith({ provider: account.provider }, ctx))
										}
									/>,
								]
							: []
					}
				/>
			) : null}
			{owner ? (
				<RowList>
					<ActionRow
						danger
						data={{ "data-radius-sign-out": "" }}
						label={t("signOut")}
						onChoose={() => setConfirming(true)}
					/>
				</RowList>
			) : null}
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
