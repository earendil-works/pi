// Global → Radius: the Pi's sign-in and what uses it. Only an owner signs in, signs out or changes a switch;
// other Admins and anyone seeing the inherited settings read the state.

import { Notice } from "@earendil-works/elanor-react";
import {
	type Access,
	ActionRow,
	ConfirmSheet,
	type Held,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useMe,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { useState } from "react";
import { AccountMachines } from "./account-machines.tsx";
import { AccountRemote } from "./account-remote.tsx";
import { AccountSwitches } from "./account-switches.tsx";
import type { RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";
import { RadiusSignIn } from "./sign-in-parts.tsx";

/** The Radius thing as Manage gives it (its Settings parts' and Home's card's). */
export type Managed = Access<typeof RadiusAccount.contract, "manage">;

/** The Radius thing as a part holds it: what its calls act on. */
export type HeldAccount = Held<typeof RadiusAccount.contract>;

/** The Settings part: see the file's head. */
export function RadiusAccountSettings({ held, readOnly }: ThingSettingsProps<typeof RadiusAccount>) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const account = useWatch(manage?.account);
	const me = useMe();
	const owner = !readOnly && me?.kind === "person" && me.owner;
	if (manage === undefined || account === undefined) return null;
	const inUse = account.status === "signedIn" || (account.status === "signInAgain" && account.why === "sessionEnded");
	return (
		<div className={styles.part} data-radius-account={account.status}>
			<RowHeading>{t("accountHeading")}</RowHeading>
			{account.status === "signInAgain" ? (
				<Notice.Root data-radius-sign-in-again={account.why} live={false} semantic="warning">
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
						value={<span data-radius-signed-in="">{t("userIn", account.user, account.organization)}</span>}
					/>
					<ValueRow label={t("gateway")} value={account.gateway} />
				</RowList>
			)}
			{account.status === "signedIn" || readOnly ? null : owner ? (
				<RadiusSignIn held={held} manage={manage} press="row" />
			) : (
				<RowNote data={{ "data-radius-owner-only": "" }}>{t("ownerOnly")}</RowNote>
			)}
			{owner && account.status !== "signedOut" ? <SignOut manage={manage} /> : null}
			{inUse ? (
				<>
					<AccountSwitches held={held} manage={manage} owner={owner} />
					<AccountRemote held={held} manage={manage} owner={owner} />
					<AccountMachines held={held} manage={manage} owner={owner} />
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
					data={{ ...PANE_OPENS, "data-radius-sign-out": "" }}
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
