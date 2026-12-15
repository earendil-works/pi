// The account (target §21 "The chrome"): the person signed in, a link to their own modal route (`MeModalRoute`) over
// the page shown, where their profile, preferences, sign-ins and Sign out are. One link at every width and in every
// place it shows (a desktop's bar, a phone's bar, an app's own `Account`), named by the person's name and what it
// opens.

import { ButtonLink } from "@earendil-works/elanor-react";
import { PersonIcon, useMe, useMessages } from "@earendil-works/p4/v1/web";
import { useModalRouteHref } from "@earendil-works/p4/v1/web/kit";
import { useMemo } from "react";
import styles from "./account.module.css";
import { CompactTip } from "./compact-tip.tsx";
import { type ChromeVariant, MeModalRoute, PersonInitial } from "./contract.web.ts";
import { messages } from "./messages.ts";
import touch from "./top-bar.module.css";

/** The account in a wide viewport's bar: the person's name. */
export function BarAccount() {
	const account = useAccount();
	if (account === undefined) return null;
	return (
		<ButtonLink
			aria-label={account.label}
			className={styles.trigger}
			data-account=""
			density="compact"
			hierarchy="tertiary"
			href={account.href}
		>
			<span className={styles.name}>{account.name}</span>
		</ButtonLink>
	);
}

/** The account in a phone's bar: the person's icon, a touch target of 48 px. */
export function PhoneBarAccount() {
	const account = useAccount();
	if (account === undefined) return null;
	return (
		<ButtonLink
			aria-label={account.label}
			className={touch.touch}
			data-account=""
			hierarchy="tertiary"
			href={account.href}
			iconStart={<PersonIcon />}
		/>
	);
}

/**
 * `Account` (the token is the chrome's contract's, `/v1/web/chrome`): the person's initial and name; compact, the
 * initial alone, its name in a tooltip too.
 */
export function AccountPart({ variant = "default" }: { readonly variant?: ChromeVariant }) {
	const account = useAccount();
	if (account === undefined) return null;
	const compact = variant === "compact";
	return (
		<CompactTip label={account.name} shown={compact}>
			<a
				aria-label={account.label}
				className={compact ? `${styles.person} ${styles.compact}` : styles.person}
				data-account=""
				href={account.href}
			>
				<PersonInitial name={account.name} />
				{compact ? null : <span className={styles.name}>{account.name}</span>}
			</a>
		</CompactTip>
	);
}

/**
 * The person signed in (`undefined` while no one is): their name, the address of their modal route over the page shown
 * and the account's accessible name (their name first, as it shows, then what it opens).
 */
function useAccount(): { readonly name: string; readonly label: string; readonly href: string } | undefined {
	const me = useMe();
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const name = me?.kind === "person" ? me.name : undefined;
	return useMemo(
		() => (name === undefined ? undefined : { name, label: t("account", name), href: href(MeModalRoute) }),
		[name, t, href],
	);
}
