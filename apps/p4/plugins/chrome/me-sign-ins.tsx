// The Sign-ins section of the person's own modal route: every browser and device signed in as them, as the modal
// route's rows, under the sign-in plugin's "Sign in another device" (a one-time link for the person). This browser's
// sign-in (the token the page started with, wherever the server's order puts it) first under its own heading, then the
// others in the server's order (the latest used first, more by More), or a line saying there are none. A row shows its
// sign-in's name and its facts under it (when last used, when and how it signed in) and ends with Sign out, an icon
// button asking in place (`ConfirmPopover`): this browser's signs the page out (as the modal route's own Sign out),
// another's ends that sign-in; where the page's host keeps its sign-in (`useSignOutOffered`) this browser's row has
// none. Once another one is signed out its row goes, the focus moves to the next row's Sign out (else to the section's
// heading) and the page says it was signed out.

import { announce, Button, IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import type { Context, SignInId } from "@earendil-works/p4/v1";
import { type MySignIn, MySignIns } from "@earendil-works/p4/v1/sign-in";
import {
	ConfirmPopover,
	ErrorLine,
	type Held,
	type Hold,
	LogoutIcon,
	NotAvailable,
	RowHeading,
	RowNote,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { pageSignIn, SignInAnotherDevice } from "@earendil-works/p4/v1/web/sign-in";
import { memo, type RefObject, useCallback, useMemo, useState } from "react";
import sections from "./me-sections.module.css";
import styles from "./me-sign-ins.module.css";
import { messages } from "./messages.ts";
import { SettingActRow, SettingRows } from "./setting-row.tsx";
import { signingOut, useSignOutOffered } from "./sign-out.ts";

/** The sign-ins' hold reads their list: the first answer carries it. */
const LIST = ["list"] as const;

/** The person's sign-ins as their hold answers them. */
type SignInsHold = Hold<typeof MySignIns, typeof LIST>;

/** The person's sign-ins held, their list there. */
type HeldSignIns = Held<typeof MySignIns, typeof LIST>;

/**
 * Signs out sign-in `signIn`, named `name` (another browser's or device's), then hands the focus to the next row's Sign
 * out (`next`; none: the section's heading).
 */
type SignOut = (signIn: SignInId, name: string, next: SignInId | undefined, ctx: Context) => Promise<void>;

/**
 * The person's sign-ins (see the file's head); `heading` the section's heading, where the focus goes once a sign-in
 * with no row after it is signed out.
 */
export function SignIns({ heading }: { readonly heading: RefObject<HTMLElement | null> }) {
	const { t } = useMessages(messages);
	const hold = useHeld(MySignIns, {}, LIST);
	return (
		<div className={sections.body} data-sign-ins="">
			<RowNote>{t("signInsHint")}</RowNote>
			<SignInAnotherDevice />
			<Listed heading={heading} hold={hold} />
		</div>
	);
}

/** What the sign-ins' hold shows: nothing while it loads, why where it can't be held, else their groups. */
function Listed({ hold, heading }: { readonly hold: SignInsHold; readonly heading: RefObject<HTMLElement | null> }) {
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Groups heading={heading} mine={hold.held} />;
	}
}

/** This browser's sign-in under its heading, then the others' under theirs (see the file's head). */
function Groups({ mine, heading }: { readonly mine: HeldSignIns; readonly heading: RefObject<HTMLElement | null> }) {
	const { t } = useMessages(messages);
	const { list } = mine.data;
	// This page's own sign-in, by the token it started with: the object is the person's, held by all their devices.
	const [own] = useState(pageSignIn);
	const here = useMemo(() => list.rows.find((row) => row.signIn === own), [list.rows, own]);
	const others = useMemo(() => list.rows.filter((row) => row.signIn !== own), [list.rows, own]);
	// The other rows' Sign out buttons by sign-in, where the focus goes once the row before one is signed out.
	const [buttons] = useState(() => new Map<SignInId, HTMLButtonElement>());
	const { revoke, more } = mine.plain;
	const signOut = useCallback<SignOut>(
		async (signIn, name, next, ctx) => {
			await revoke({ signIn }, ctx);
			// Asked no more (Back closed the question): nothing of it is on screen to act on.
			if (ctx.abortSignal?.aborted === true) return;
			const target = (next === undefined ? undefined : buttons.get(next)) ?? heading.current;
			if (target === null) return;
			target.focus();
			announce(t("signedOut", name), target);
		},
		[revoke, buttons, heading, t],
	);
	const paging = useAction(mine);
	return (
		<>
			{here === undefined ? null : (
				<section className={sections.group} data-sign-in-group="here">
					<RowHeading>{t("thisBrowser")}</RowHeading>
					<SettingRows>
						<HereRow row={here} />
					</SettingRows>
				</section>
			)}
			<section className={sections.group} data-sign-in-group="others">
				<RowHeading>{t("otherSignIns")}</RowHeading>
				{others.length === 0 && !list.moreAfter ? (
					<RowNote>{t("noOtherSignIns")}</RowNote>
				) : (
					<SettingRows data={{ "data-sign-in-list": "" }}>
						{others.map((row, at) => (
							<OtherRow
								buttons={buttons}
								key={row.signIn}
								next={others[at + 1]?.signIn}
								row={row}
								signOut={signOut}
							/>
						))}
					</SettingRows>
				)}
				{list.moreAfter ? (
					<Button
						className={sections.more}
						data-sign-ins-more=""
						disabled={paging.pending}
						hierarchy="tertiary"
						onClick={() => paging.run((ctx) => more(ctx))}
					>
						{t("more")}
					</Button>
				) : null}
				<ErrorLine text={paging.error} />
			</section>
		</>
	);
}

/**
 * This browser's row: its name, how it signed in, and Sign out, which signs the page out once asked (none where the
 * page's host keeps its sign-in).
 */
const HereRow = memo(function HereRow({ row }: { readonly row: MySignIn }) {
	const { t } = useMessages(messages);
	const signedIn = useSignedIn(row);
	const offered = useSignOutOffered();
	return (
		<SettingActRow
			data={{ "data-sign-in": row.signIn, "data-this-browser": "" }}
			description={<Facts facts={[signedIn]} />}
			label={<span data-sign-in-name="">{row.label === "" ? t("aBrowser") : row.label}</span>}
		>
			{offered ? (
				<ConfirmPopover
					act={t("signOut")}
					data={{ "data-sign-in-ask": row.signIn }}
					onConfirm={signingOut}
					text={t("signOutHereWhat")}
					title={t("signOutHereAsk")}
					trigger={<SignOutButton data-sign-in-out={row.signIn} label={t("signOutHere")} />}
				/>
			) : null}
		</SettingActRow>
	);
});

/**
 * Another browser's or device's row: its name, when last used and how it signed in, and Sign out, which ends it once
 * asked; its button kept in `buttons` while shown, `next` the sign-in of the row after it.
 */
const OtherRow = memo(function OtherRow({
	row,
	next,
	signOut,
	buttons,
}: {
	readonly row: MySignIn;
	readonly next: SignInId | undefined;
	readonly signOut: SignOut;
	readonly buttons: Map<SignInId, HTMLButtonElement>;
}) {
	const { t } = useMessages(messages);
	const signedIn = useSignedIn(row);
	const name = row.label === "" ? t("aBrowser") : row.label;
	const { signIn } = row;
	const kept = useCallback(
		(button: HTMLButtonElement | null) => {
			if (button === null) buttons.delete(signIn);
			else buttons.set(signIn, button);
		},
		[buttons, signIn],
	);
	return (
		<SettingActRow
			data={{ "data-sign-in": signIn }}
			description={<Facts facts={[t("lastUsed", row.lastUsedAt), signedIn]} />}
			label={<span data-sign-in-name="">{name}</span>}
		>
			<ConfirmPopover
				act={t("signOut")}
				data={{ "data-sign-in-ask": signIn }}
				onConfirm={(ctx) => signOut(signIn, name, next, ctx)}
				text={t("signOutOfWhat", row.lastUsedAt)}
				title={t("signOutOfAsk", name)}
				trigger={<SignOutButton data-sign-in-out={signIn} label={t("signOutOf", name)} ref={kept} />}
			/>
		</SettingActRow>
	);
});

/** How sign-in `row` signed in: its day, and the provider's title where that provider is still there. */
function useSignedIn(row: MySignIn): string {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return row.via === undefined ? t("signedIn", row.createdAt) : t("signedInWith", row.createdAt, text(row.via));
}

/** A sign-in's facts under its name, a dot between two on one line, none starting one (one a line on a phone). */
function Facts({ facts }: { readonly facts: readonly string[] }) {
	return (
		<span className={styles.facts} data-sign-in-facts="">
			<span className={styles.factLine}>
				{facts.map((fact) => (
					<span className={styles.fact} key={fact}>
						{fact}
					</span>
				))}
			</span>
		</span>
	);
}

/**
 * A row's Sign out: Elanor's icon button at its own size named `label`, which its tooltip shows on a desktop; on a
 * phone a finger's target around it. `props` are what its popover's trigger hands it.
 */
function SignOutButton({ label, ...props }: IconButtonProps & { readonly label: string }) {
	const narrow = useNarrowViewport();
	return (
		<Tooltip.Root disabled={narrow}>
			<Tooltip.Trigger render={<IconButton {...props} aria-label={label} className={styles.signOut} />}>
				<LogoutIcon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup data-sign-in-tip="">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
