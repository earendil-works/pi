// The person's own page, `/me` (target §10): their name and their sign-ins (`MySignIns`), one item each, the same at
// any width: the browser or device it was made on ("A browser" in the reader's language when it named neither), then
// how it signed in (the provider's title), since when and when last used; this browser's first (`current`), marked,
// with Sign out, then the others as the server orders them (the latest used first) with End (that sign-in's links
// close). Only they see it. Their rename, groups and preferences come with the people pages and the preferences.

import { Button, Chip, PageHeader, Table } from "@earendil-works/elanor-react";
import { type MySignIn, MySignIns, type Reference } from "@earendil-works/p4/v1";
import {
	type LiveRef,
	useAction,
	useHeld,
	useLive,
	useMe,
	useMessages,
	useMessageText,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { Fragment, type ReactNode } from "react";
import { ErrorLine } from "./error-line.tsx";
import styles from "./me-page.module.css";
import { messages } from "./messages.ts";
import { signingOut } from "./sign-out.ts";

/** `/me`: the person's name and their sign-ins. */
export function MePage() {
	const { t } = useMessages(messages);
	const me = useMe();
	const mine = useLive(useHeld(MySignIns, {}) as (Reference<typeof MySignIns> & LiveRef) | undefined);
	const list = useWatch(mine?.list);
	const current = useWatch(mine?.current);
	const action = useAction();
	return (
		<div className={styles.me} data-me="">
			<PageHeader.Root>
				<PageHeader.Title level={1}>{me?.kind === "person" ? me.name : t("me")}</PageHeader.Title>
				<PageHeader.Description>{t("meHint")}</PageHeader.Description>
			</PageHeader.Root>
			<section className={styles.section} data-sign-ins="">
				<PageHeader.Root>
					<PageHeader.Title level={2}>{t("signIns")}</PageHeader.Title>
					<PageHeader.Description>{t("signInsHint")}</PageHeader.Description>
				</PageHeader.Root>
				<ErrorLine text={action.error} />
				{list === undefined || current === undefined || mine === undefined ? null : (
					<Table.Container>
						<Table.Root data-sign-in-list="">
							<Table.Body>
								{current === null ? null : (
									<SignInItem row={current} current>
										<Button
											data-sign-in-out=""
											density="compact"
											disabled={action.pending}
											hierarchy="secondary"
											onClick={() => action.run(signingOut)}
										>
											{t("signOut")}
										</Button>
									</SignInItem>
								)}
								{list.rows.map((row) => (
									<SignInItem key={row.id} row={row} current={false}>
										<Button
											data-sign-in-end={row.id}
											density="compact"
											disabled={action.pending}
											hierarchy="secondary"
											onClick={() => action.run((ctx) => mine.revoke({ id: row.id }, ctx))}
										>
											{t("end")}
										</Button>
									</SignInItem>
								))}
							</Table.Body>
						</Table.Root>
					</Table.Container>
				)}
				{list?.moreAfter === true && mine !== undefined ? (
					<Button
						data-sign-ins-more=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => mine.more(ctx))}
					>
						{t("more")}
					</Button>
				) : null}
			</section>
		</div>
	);
}

/** One sign-in's item: its label (this browser's marked), how and when, and its action (`children`). */
function SignInItem(props: { readonly row: MySignIn; readonly current: boolean; readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { row } = props;
	return (
		<Table.Row data-sign-in={row.id}>
			<Table.Cell>
				<Table.CellPrimary>
					<span className={styles.name}>
						{row.label === "" ? t("aBrowser") : row.label}
						{props.current ? (
							<Chip.Root data-this-browser="" density="compact" variant="soft">
								<Chip.Label>{t("thisBrowser")}</Chip.Label>
							</Chip.Root>
						) : null}
					</span>
				</Table.CellPrimary>
				<Table.CellSecondary>
					{[
						...(row.via === undefined ? [] : [text(row.via)]),
						t("since", row.created),
						t("lastUsedAt", row.lastUsed),
					].map((part, index) => (
						// Each part whole on its line: the details wrap at the spaces between them.
						<Fragment key={part}>
							{index === 0 ? null : " · "}
							<span className={styles.part}>{part}</span>
						</Fragment>
					))}
				</Table.CellSecondary>
			</Table.Cell>
			<Table.Cell className={styles.action}>{props.children}</Table.Cell>
		</Table.Row>
	);
}
