// The person's own page, `/me` (target §10): their name and their sign-ins (`MySignIns`), one item each, the same at
// any width: the browser or device it was made on ("A browser" in the reader's language when it named neither), then
// how it signed in (the provider's title), since when and when last used; in the server's order (the latest used
// first). This browser's (the sign-in of the token the page started with, wherever it falls) is marked and has Sign
// out; the others have End (that sign-in's links close). Only they see it. The heading marks an owner ("Owner");
// between it and the sign-ins, their details (`PersonDetails`, the things plugin's: their name with Rename, their
// groups) and the editors contributed to PreferenceViews (target §16).

import { Button, Chip, Heading, PageHeader, Table } from "@earendil-works/elanor-react";
import { type MySignIn, MySignIns } from "@earendil-works/p4/v1";
import {
	PersonDetails,
	PreferenceViews,
	pageSignIn,
	useAction,
	useHeld,
	useLive,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import styles from "./me-page.module.css";
import { messages } from "./messages.ts";
import { signingOut } from "./sign-out.ts";
import { ViewBoundary } from "./view-boundary.tsx";

/** The sign-ins' hold names their list: the first answer carries it. */
const LIST = { follow: ["list"] } as const;

/** `/me`: the person's details, preference editors and sign-ins. */
export function MePage() {
	const { t } = useMessages(messages);
	const me = useMe();
	const preferences = useRegistry(PreferenceViews);
	const text = useMessageText();
	const mine = useLive(useHeld(MySignIns, {}, LIST));
	const list = useWatch(mine?.list);
	// This page's own sign-in, by the token it started with: the object is the person's, held by all their devices.
	const [own] = useState(pageSignIn);
	const action = useAction();
	return (
		<div className={styles.me} data-me="">
			<PageHeader.Root>
				<Heading level={1} size={3}>
					<span className={styles.name}>
						{me?.kind === "person" ? me.name : t("me")}
						{me?.kind === "person" && me.owner ? (
							<Chip.Root data-me-owner="" density="compact" variant="soft">
								<Chip.Label>{t("owner")}</Chip.Label>
							</Chip.Root>
						) : null}
					</span>
				</Heading>
				<PageHeader.Description>{t("meHint")}</PageHeader.Description>
			</PageHeader.Root>
			{me?.kind === "person" ? <PersonDetails person={me.person} /> : null}
			{preferences !== undefined && preferences.length > 0 ? (
				<section className={styles.section} data-preferences="">
					<Heading level={2} size={5}>
						{t("preferences")}
					</Heading>
					{preferences.map(({ preference, title, View }) => (
						<div className={styles.section} key={preference.name}>
							<Heading level={3} size={6}>
								{text(title)}
							</Heading>
							<ViewBoundary code={[View]} details={t("details")} title={t("stopped")}>
								<View />
							</ViewBoundary>
						</div>
					))}
				</section>
			) : null}
			<section className={styles.section} data-sign-ins="">
				<PageHeader.Root>
					<Heading level={2} size={5}>
						{t("signIns")}
					</Heading>
					<PageHeader.Description>{t("signInsHint")}</PageHeader.Description>
				</PageHeader.Root>
				<ErrorLine text={action.error} />
				{list === undefined || mine === undefined ? null : (
					<Table.Container>
						<Table.Root data-sign-in-list="">
							<Table.Body>
								{list.rows.map((row) =>
									row.signIn === own ? (
										<SignInItem
											key={row.signIn}
											row={row}
											mark={
												<Chip.Root data-this-browser="" density="compact" variant="soft">
													<Chip.Label>{t("thisBrowser")}</Chip.Label>
												</Chip.Root>
											}
										>
											<Button
												data-sign-in-out=""
												disabled={action.pending}
												hierarchy="secondary"
												onClick={() => action.run(signingOut)}
											>
												{t("signOut")}
											</Button>
										</SignInItem>
									) : (
										<SignInItem key={row.signIn} row={row} mark={null}>
											<Button
												data-sign-in-end={row.signIn}
												disabled={action.pending}
												hierarchy="secondary"
												onClick={() => action.run((ctx) => mine.revoke({ signIn: row.signIn }, ctx))}
											>
												{t("end")}
											</Button>
										</SignInItem>
									),
								)}
							</Table.Body>
						</Table.Root>
					</Table.Container>
				)}
				{list?.moreAfter === true && mine !== undefined ? (
					<Button data-sign-ins-more="" hierarchy="tertiary" onClick={() => action.run((ctx) => mine.more(ctx))}>
						{t("more")}
					</Button>
				) : null}
			</section>
		</div>
	);
}

/** One sign-in's item: its label with `mark` beside it (this browser's chip), how and when, its action (`children`). */
function SignInItem(props: { readonly row: MySignIn; readonly mark: ReactNode; readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { row } = props;
	return (
		<Table.Row data-sign-in={row.signIn}>
			<Table.Cell>
				<Table.CellPrimary>
					<span className={styles.name}>
						{row.label === "" ? t("aBrowser") : row.label}
						{props.mark}
					</span>
				</Table.CellPrimary>
				<Table.CellSecondary className={styles.details}>
					{[
						...(row.via === undefined ? [] : [["via", text(row.via)] as const]),
						["since", t("since", row.createdAt)] as const,
						["lastUsed", t("lastUsedAt", row.lastUsedAt)] as const,
					].map(([part, words]) => (
						<span className={styles.part} data-detail={part} key={part}>
							{words}
						</span>
					))}
				</Table.CellSecondary>
			</Table.Cell>
			<Table.Cell className={styles.action}>{props.children}</Table.Cell>
		</Table.Row>
	);
}
