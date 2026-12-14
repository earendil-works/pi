// The person's own page, `/me` (target §10), on the Settings frame's rows: the head (their icon, their name renamed in
// place, `PersonName`; "Owner" for an owner and that only they see it), their groups (`PersonDetails`, the things
// plugin's), then their sign-ins (`MySignIns`), one row each, the same at any width: the browser or device it was made
// on ("A browser" in the reader's language when it named neither), at its end "This browser" for this page's own (the
// sign-in of the token the page started with, wherever it falls), else the day and time it was last used; in the
// server's order (the latest used first), More while the server has more. A row opens its sheet (the one rule for
// every row): how it signed in (the provider's title), since when and when last used, and last in the danger colour
// Sign out for this browser's, End for another's (that sign-in's links close). Between their groups and the sign-ins,
// the editors contributed to `PreferenceViews` (target §16), each under its title. Only they see it. Sign-ins that
// can't be held say why under their heading.

import type { Context } from "@earendil-works/p4/v1";
import { type MySignIn, MySignIns } from "@earendil-works/p4/v1/sign-in";
import {
	ActionRow,
	ComputerIcon,
	ErrorLine,
	LogoutIcon,
	PersonDetails,
	PersonIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { PersonName } from "@earendil-works/p4/v1/web/kit";
import { PreferenceViews } from "@earendil-works/p4/v1/web/preferences";
import { pageSignIn } from "@earendil-works/p4/v1/web/sign-in";
import { useState } from "react";
import styles from "./me-page.module.css";
import { messages } from "./messages.ts";
import { signingOut } from "./sign-out.ts";
import { ViewBoundary } from "./view-boundary.tsx";

/** The sign-ins' hold reads their list: the first answer carries it. */
const LIST = ["list"] as const;

/** `/me`: the person's head, groups, preference editors and sign-ins. */
export function MePage() {
	const { t } = useMessages(messages);
	const me = useMe();
	const preferences = useRegistry(PreferenceViews);
	const text = useMessageText();
	const hold = useHeld(MySignIns, {}, LIST);
	const mine = hold.kind === "ready" ? hold.held : undefined;
	const list = mine?.data.list;
	// This page's own sign-in, by the token it started with: the object is the person's, held by all their devices.
	const [own] = useState(pageSignIn);
	// The sign-in whose sheet is open.
	const [open, setOpen] = useState<MySignIn["signIn"] | undefined>(undefined);
	const action = useAction(mine);
	const shown = list?.rows.find((row) => row.signIn === open);
	return (
		<div className={styles.face} data-me="">
			<div className={styles.head}>
				<span className={styles.icon}>
					<PersonIcon />
				</span>
				<div className={styles.headText}>
					{me?.kind === "person" ? <PersonName person={me.person} /> : null}
					<span className={styles.line}>
						{me?.kind === "person" && me.owner ? (
							<>
								<span data-me-owner="">{t("owner")}</span>
								{" · "}
							</>
						) : null}
						{t("meHint")}
					</span>
				</div>
			</div>
			{me?.kind === "person" ? <PersonDetails person={me.person} /> : null}
			{preferences !== undefined && preferences.length > 0 ? (
				<section data-preferences="">
					{preferences.map(({ preference, title, component: View }) => (
						<div key={preference.name}>
							<RowHeading>{text(title)}</RowHeading>
							<ViewBoundary code={[View]} details={t("details")} title={t("stopped")}>
								<View />
							</ViewBoundary>
						</div>
					))}
				</section>
			) : null}
			<section data-sign-ins="">
				<RowHeading>{t("signIns")}</RowHeading>
				<RowNote>{t("signInsHint")}</RowNote>
				<ErrorLine text={action.error} />
				{/* The sign-ins can't be held: why, not an empty list. */}
				<ErrorLine text={hold.kind === "failed" ? hold.error : undefined} />
				{list === undefined || mine === undefined ? null : (
					<RowList data={{ "data-sign-in-list": "" }}>
						{list.rows.map((row) => (
							<SignInRow
								key={row.signIn}
								onChoose={() => setOpen(row.signIn)}
								own={row.signIn === own}
								row={row}
							/>
						))}
						{list.moreAfter ? (
							<ActionRow
								data={{ "data-sign-ins-more": "" }}
								disabled={action.pending}
								label={t("more")}
								onChoose={() => action.run((ctx) => mine.plain.more(ctx))}
							/>
						) : null}
					</RowList>
				)}
			</section>
			{shown === undefined || mine === undefined ? null : (
				<SignInSheet
					onClose={() => setOpen(undefined)}
					onEnd={(ctx) => mine.plain.revoke({ signIn: shown.signIn }, ctx)}
					own={shown.signIn === own}
					row={shown}
				/>
			)}
		</div>
	);
}

/** A sign-in's row: its label, at its end "This browser" for this page's own, else when it was last used. */
function SignInRow({
	row,
	own,
	onChoose,
}: {
	readonly row: MySignIn;
	readonly own: boolean;
	readonly onChoose: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<ValueRow
			data={own ? { "data-sign-in": row.signIn, "data-this-browser": "" } : { "data-sign-in": row.signIn }}
			Icon={ComputerIcon}
			label={row.label === "" ? t("aBrowser") : row.label}
			onChoose={onChoose}
			value={own ? t("thisBrowser") : t("whenShort", row.lastUsedAt)}
		/>
	);
}

/** A sign-in's sheet: how and when, then Sign out (this browser's) or End (another's), a refusal above them. */
function SignInSheet({
	row,
	own,
	onEnd,
	onClose,
}: {
	readonly row: MySignIn;
	readonly own: boolean;
	readonly onEnd: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const action = useAction();
	return (
		<RowSheet
			data={{ "data-sign-in-sheet": row.signIn }}
			Icon={ComputerIcon}
			line={own ? t("thisBrowser") : row.via === undefined ? null : text(row.via)}
			onClose={onClose}
			title={row.label === "" ? t("aBrowser") : row.label}
		>
			{({ close }) => (
				<>
					<RowList>
						{row.via === undefined ? null : <ValueRow label={t("via")} value={text(row.via)} />}
						<ValueRow label={t("sinceLabel")} value={t("when", row.createdAt)} />
						<ValueRow label={t("lastUsedLabel")} value={t("when", row.lastUsedAt)} />
						{own ? (
							<ActionRow
								danger
								data={{ "data-sign-in-out": "" }}
								disabled={action.pending}
								Icon={LogoutIcon}
								label={t("signOut")}
								onChoose={() => action.run(signingOut)}
							/>
						) : (
							<ActionRow
								danger
								data={{ "data-sign-in-end": row.signIn }}
								disabled={action.pending}
								Icon={LogoutIcon}
								label={t("end")}
								onChoose={() =>
									action.run(async (ctx) => {
										await onEnd(ctx);
										close();
									})
								}
							/>
						)}
					</RowList>
					<ErrorLine text={action.error} />
				</>
			)}
		</RowSheet>
	);
}
