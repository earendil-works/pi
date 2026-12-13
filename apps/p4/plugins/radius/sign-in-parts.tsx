// The sign-in parts Settings → Radius and Home's Radius card (`setup-card.tsx`) share, so the two never drift: the row
// opening the Pi's Radius account (`OpenAccountRow`), an owner's ways to sign the Pi in while it is signed out (`SignInChoices`: "Use the Radius account “<name>”" for each
// OAuth Radius account in Pi they manage, the one it was last signed in with first, named by its name in Pi only: whom
// it signs in as now is read only once it is used, and Settings shows it then; and Sign in to Radius), and a fresh
// sign-in alone (`FreshSignIn`, with rows of its caller's before it). Sign in to Radius is the press of the shared
// sign-in form of a Radius account (Auth's `SignInForm`, by browser or device code, OAuth only), shown in place, so one
// press opens Radius's page; a finished sign-in signs the Pi in at once (`signIn`), an account picked signs it in with
// it (`signInWith`); a refusal shows under the rows. Sign in to Radius is a row under them on a Settings face, a button
// on a card (Home's, where it is the card's one call to act).

import type { IdOf, WorkspaceId } from "@earendil-works/p4/v1";
import { idOf } from "@earendil-works/p4/v1";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import {
	type Action,
	ActionRow,
	ErrorLine,
	RowList,
	useAction,
	useLinks,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import type { ReactNode } from "react";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import type { AccountState } from "./contract.ts";
import { messages } from "./messages.ts";
import { LOGIN_FLOW, RadiusLogin, SETTINGS } from "./own.ts";

/** The row opening Radius account `provider`'s Settings (where its session is signed in again), seen from `workspace`. */
export function OpenAccountRow({
	workspace,
	provider,
}: {
	readonly workspace: WorkspaceId;
	readonly provider: ProviderId;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<ActionRow
			data={{ "data-radius-open-account": "" }}
			href={links.href({ kind: "thing", workspace, thing: provider }, SETTINGS)}
			label={t("openAccount")}
		/>
	);
}

/** The methods a Radius account signs the Pi in with: OAuth (by browser or device code), never an API key. */
const OAUTH = ["oauth"] as const;

/** How Sign in to Radius is drawn: a row on a Settings face, a button on a card. */
type Press = "row" | "button";

/** The account the Pi was last signed in with, while signed out (see `AccountState`). */
type Last = Extract<AccountState, { readonly status: "signedOut" }>["last"];

/**
 * The ways to sign in while signed out (see the file's head): the Radius thing (`held`, and as Manage gives it,
 * `manage`), the accounts listed in `workspace` (Pi), the one it was `last` signed in with first.
 */
export function SignInChoices({
	held,
	manage,
	workspace,
	last,
	press,
	secondary,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly workspace: WorkspaceId;
	readonly last: Last;
	readonly press: Press;
	/** Drawn beside Sign in to Radius, in its row (the card's Not now). */
	readonly secondary?: ReactNode;
}) {
	const action = useAction(held);
	const listed = useThings(workspace, { kind: RadiusLogin });
	const use = (provider: ProviderId) => action.run((ctx) => manage.signInWith({ provider }, ctx));
	const found = (listed.kind === "ready" ? listed.rows : []).flatMap((row) => {
		const account = idOf(RadiusLogin, row);
		return account === undefined ? [] : [{ account, name: row.name }];
	});
	// The account last signed in with first, then the others as listed.
	const ordered = [
		...found.filter(({ account }) => account === last),
		...found.filter(({ account }) => account !== last),
	];
	const rows = ordered.map(({ account, name }) => (
		<UseAccount account={account} key={account} name={name} onUse={use} workspace={workspace} />
	));
	return <FreshSignIn action={action} manage={manage} press={press} rows={rows} secondary={secondary} />;
}

/**
 * The sign-in form, its press Sign in to Radius, after `rows` (the caller's, drawn with it), for the Radius thing
 * `manage`; `action` runs every row's and the form's choice, its refusal shown under them.
 */
export function FreshSignIn({
	manage,
	press,
	rows,
	action,
	secondary,
}: {
	readonly manage: Managed;
	readonly press: Press;
	readonly rows: readonly ReactNode[];
	readonly action: Action;
	/** Drawn beside Sign in to Radius, in its row (the card's Not now). */
	readonly secondary?: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			{rows.length === 0 ? null : <RowList>{rows}</RowList>}
			<SignInForm
				flow={LOGIN_FLOW}
				label={t("signIn")}
				methods={OAUTH}
				name={t("plugin")}
				onDone={(attempt) => action.run((ctx) => manage.signIn({ attempt }, ctx))}
				press={press}
				secondary={secondary}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

/** "Use … Radius account" for Radius account `account` in `workspace`, when it signs in by OAuth and the reader manages it. */
function UseAccount({
	workspace,
	account,
	name,
	onUse,
}: {
	readonly workspace: WorkspaceId;
	readonly account: IdOf<typeof RadiusLogin>;
	readonly name: string;
	readonly onUse: (provider: ProviderId) => void;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(RadiusLogin, workspace, account, INFO);
	if (hold.kind !== "ready" || hold.held.data.info.method !== "oauth" || hold.held.can.manage === undefined)
		return null;
	return (
		<ActionRow
			data={{ "data-radius-use-account": account }}
			label={t("useAccountNamed", name)}
			onChoose={() => onUse(account)}
		/>
	);
}

/** What `UseAccount` reads of a Radius account: its plain `info` (how it signs in). */
const INFO = ["info"] as const;
