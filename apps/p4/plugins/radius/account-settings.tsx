// Global → Radius: the Pi's sign-in and what uses it. Only an owner signs in, signs out or changes a switch;
// other Admins and anyone seeing the inherited settings read the state. A switch a lock from the config files fixes
// (`useLockedFields`) is read only for everyone, the lock's words below the switches; while that loads, none is
// offered.

import { Notice } from "@earendil-works/elanor-react";
import { thingsMessages } from "@earendil-works/p4/v1";
import {
	type Access,
	ActionRow,
	ConfirmSheet,
	LockIcon,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useLockedFields,
	useMe,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { AccountMachines } from "./account-machines.tsx";
import { AccountRemote } from "./account-remote.tsx";
import { AccountSwitches } from "./account-switches.tsx";
import { type AccountSwitch, RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";
import { RadiusSignIn } from "./sign-in-parts.tsx";

/** The Radius thing as Manage gives it (its Settings parts'). */
export type Managed = Access<typeof RadiusAccount.contract, "manage">;

/** The Settings part: see the file's head. */
export function RadiusAccountSettings({ held, readOnly, thing }: ThingSettingsProps<typeof RadiusAccount>) {
	const { t } = useMessages(messages);
	const words = useMessages(thingsMessages);
	const manage = held.can.manage;
	const account = useWatch(manage?.account);
	const me = useMe();
	const locks = useLockedFields(RadiusAccount.name, thing);
	const owner = !readOnly && me?.kind === "person" && me.owner;
	if (manage === undefined || account === undefined) return null;
	const fixed = (field: AccountSwitch) => locks === "loading" || locks?.fields.has(field) === true;
	const inUse = account.status === "signedIn" || (account.status === "signInAgain" && account.why === "sessionEnded");
	return (
		<div className={styles.part} data-radius-account={account.status}>
			<RowHeading>{t("accountHeading")}</RowHeading>
			{account.status === "signInAgain" ? (
				<Notice.Root
					className={styles.notice}
					data-radius-sign-in-again={account.why}
					live={false}
					semantic="warning"
				>
					<Notice.Icon />
					<Notice.Title>{t(account.why)}</Notice.Title>
				</Notice.Root>
			) : null}
			{account.status === "signedOut" ? (
				<RowNote>{t("signedOutHint")}</RowNote>
			) : (
				<RowList>
					<ValueRow
						label={t(account.status === "signedIn" ? "signedInAs" : "lastSignedInAs")}
						value={
							<span data-radius-signed-in="">
								{account.user === null ? account.organization : t("userIn", account.user, account.organization)}
							</span>
						}
					/>
					<ValueRow label={t("gateway")} value={account.gateway} />
				</RowList>
			)}
			{account.status === "signedIn" || readOnly ? null : owner ? (
				<RadiusSignIn manage={manage} />
			) : (
				<RowNote data={{ "data-radius-owner-only": "" }}>{t("ownerOnly")}</RowNote>
			)}
			{owner && account.status !== "signedOut" ? <SignOut manage={manage} /> : null}
			{inUse ? (
				<>
					<AccountSwitches fixed={fixed} manage={manage} owner={owner} />
					{locks === null || locks === "loading" ? null : (
						<RowNote data={{ "data-radius-locked": locks.by }} Icon={LockIcon}>
							{words.t("policyLocked", locks.by)}
						</RowNote>
					)}
					<AccountRemote fixed={fixed} manage={manage} owner={owner} />
					<AccountMachines fixed={fixed} manage={manage} owner={owner} />
				</>
			) : null}
		</div>
	);
}

/** Ask before stopping the services that use this sign-in. */
function SignOut({ manage }: { readonly manage: Managed }) {
	const { t } = useMessages(messages);
	const [confirming, setConfirming] = useState(false);
	return (
		<>
			<RowList>
				<ActionRow
					danger
					data={{ "data-radius-sign-out": "" }}
					label={t("signOut")}
					onChoose={() => setConfirming(true)}
				/>
			</RowList>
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
