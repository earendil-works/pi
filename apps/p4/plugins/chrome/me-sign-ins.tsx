// The Sign-ins section of the person's own modal route: every browser and device signed in as them, the latest used
// first, as the modal route's rows; a row opens its sign-in's sheet (how and when, then Sign out for this browser's or
// End for another's). "This browser" marks the sign-in of the token the page started with, wherever it falls in the
// server's order.

import { Button } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { type MySignIn, MySignIns } from "@earendil-works/p4/v1/sign-in";
import {
	ActionRow,
	ComputerIcon,
	ErrorLine,
	LogoutIcon,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { pageSignIn } from "@earendil-works/p4/v1/web/sign-in";
import { useState } from "react";
import styles from "./me-sections.module.css";
import { messages } from "./messages.ts";
import { SettingButtonRow, SettingRows } from "./setting-row.tsx";
import { signingOut } from "./sign-out.ts";

/** The sign-ins' hold reads their list: the first answer carries it. */
const LIST = ["list"] as const;

/** The person's sign-ins, the latest used first; a row opens its sheet. */
export function SignIns() {
	const { t } = useMessages(messages);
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
		<div className={styles.body} data-sign-ins="">
			<RowNote>{t("signInsHint")}</RowNote>
			<ErrorLine text={action.error} />
			{/* The sign-ins can't be held: why, not an empty list. */}
			<ErrorLine text={hold.kind === "failed" ? hold.error : undefined} />
			{list === undefined || mine === undefined ? null : (
				<SettingRows data={{ "data-sign-in-list": "" }}>
					{list.rows.map((row) => (
						<SignInRow key={row.signIn} onChoose={() => setOpen(row.signIn)} own={row.signIn === own} row={row} />
					))}
				</SettingRows>
			)}
			{list?.moreAfter === true && mine !== undefined ? (
				<Button
					className={styles.more}
					data-sign-ins-more=""
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => mine.plain.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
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
		<SettingButtonRow
			data={own ? { "data-sign-in": row.signIn, "data-this-browser": "" } : { "data-sign-in": row.signIn }}
			label={row.label === "" ? t("aBrowser") : row.label}
			onChoose={onChoose}
			value={own ? t("thisBrowser") : t("whenShort", row.lastUsedAt)}
		/>
	);
}

/**
 * A sign-in's sheet: how and when, then Sign out (this browser's: neutral, as everywhere) or End (another's: the danger
 * colour, it takes a device's sign-in away), a refusal under them.
 */
function SignInSheet({
	row,
	own,
	onEnd,
	onClose,
}: {
	readonly row: MySignIn;
	readonly own: boolean;
	readonly onEnd: (ctx: Context) => Promise<boolean>;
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
								data={{ "data-sign-in-out": "" }}
								disabled={action.pending}
								Icon={LogoutIcon}
								label={t("signOut")}
								onChoose={() => action.run(signingOut)}
								plain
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
