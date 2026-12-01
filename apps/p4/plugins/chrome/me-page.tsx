// The person's own page, `/me` (target §10): their name and their sign-ins (`MySignIns`): each browser and device
// signed in as them, through which provider, since when, last used; this browser marked with Sign out, the others with
// End (that sign-in's links close). Only they see it. Their rename, groups and preferences come with the people pages
// and the preferences.

import { Button, PageHeader, Table } from "@earendil-works/elanor-react";
import { MySignIns, type Reference } from "@earendil-works/p4/v1";
import {
	type LiveRef,
	signOut,
	useAction,
	useHeld,
	useLive,
	useMe,
	useMessages,
	useWatch,
} from "@earendil-works/p4/v1/web";
import styles from "./me-page.module.css";
import { messages } from "./messages.ts";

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
				{action.error === undefined ? null : (
					<p className={styles.error} data-sign-ins-error="" role="alert">
						{action.error}
					</p>
				)}
				{list === undefined || mine === undefined ? null : (
					<Table.Container>
						<Table.Root>
							<Table.Head>
								<Table.Row>
									<Table.HeaderCell>{t("label")}</Table.HeaderCell>
									<Table.HeaderCell>{t("provider")}</Table.HeaderCell>
									<Table.HeaderCell>{t("created")}</Table.HeaderCell>
									<Table.HeaderCell>{t("lastUsed")}</Table.HeaderCell>
									<Table.HeaderCell />
								</Table.Row>
							</Table.Head>
							<Table.Body>
								{list.rows.map((row) => (
									<Table.Row data-sign-in={row.id} key={row.id}>
										<Table.Cell>
											<Table.CellPrimary>{row.label}</Table.CellPrimary>
											<Table.CellSecondary>
												{row.id === current ? t("thisBrowser") : t(row.kind)}
											</Table.CellSecondary>
										</Table.Cell>
										<Table.Cell>{row.provider}</Table.Cell>
										<Table.Cell>{t("at", row.created)}</Table.Cell>
										<Table.Cell>{t("at", row.lastUsed)}</Table.Cell>
										<Table.Cell>
											{row.id === current ? (
												<Button
													data-sign-in-out=""
													density="compact"
													disabled={action.pending}
													hierarchy="secondary"
													onClick={() => action.run((ctx) => signOut(ctx))}
												>
													{t("signOut")}
												</Button>
											) : (
												<Button
													data-sign-in-end={row.id}
													density="compact"
													disabled={action.pending}
													hierarchy="secondary"
													onClick={() => action.run((ctx) => mine.revoke({ id: row.id }, ctx))}
												>
													{t("end")}
												</Button>
											)}
										</Table.Cell>
									</Table.Row>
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
