// Personal app grants and activity stay visible when an owner pauses guest access.

import { announce, Button, CopyButton, IconButton, Stack } from "@earendil-works/elanor-react";
import { type Context, isLoopback, NO_TIME, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AddIcon,
	ConfirmPopover,
	ErrorLine,
	type Held,
	LogoutIcon,
	NotAvailable,
	type PlainAccess,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
	useSheet,
	useTargetNames,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { usePlaceAt } from "@earendil-works/pi-roam/v1/web/kit";
import { memo, useCallback, useRef } from "react";
import { ConnectSheet, serverUrl } from "./connect-sheet.tsx";
import styles from "./connected-apps.module.css";
import { type AppAction, type AppId, type ConnectedApp, ConnectedApps } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["apps", "activity", "owner", "allowGuests"] as const;

type Mine = Held<typeof ConnectedApps, typeof READ>;

type Access = PlainAccess<typeof ConnectedApps>;

/** Your settings → Sign-ins and security → Connected apps. */
export function ConnectedAppsSection() {
	const hold = useHeld(ConnectedApps, {}, READ);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Section mine={hold.held} />;
	}
}

function Section({ mine }: { readonly mine: Mine }) {
	const { t } = useMessages(messages);
	const { apps, activity, owner, allowGuests } = mine.data;
	const access = mine.plain;
	// Follow renames for current places. If a workspace is gone, the app still names its original scope.
	const placeAt = usePlaceAt();
	const { workspaces } = useTargetNames({
		workspaces: [...apps.rows.map((row) => row.workspace), ...activity.rows.map((row) => row.workspace)],
	});
	const place = (workspace: WorkspaceId) => {
		const current = workspaces.get(workspace);
		return current && placeAt(workspace, current.name);
	};
	const allowed = owner || allowGuests;
	const secure = location.protocol === "https:" || isLoopback(new URL(location.href));
	const heading = useRef<HTMLSpanElement>(null);
	const revoke = useCallback(
		async (row: ConnectedApp, ctx: Context) => {
			await access.revoke({ app: row.app }, ctx);
			// After removal the question has no trigger to return to. Back ends the question without moving focus.
			if (ctx.abortSignal?.aborted || !heading.current) return;
			heading.current.focus();
			announce(t("revoked", `${row.label} ${publicTag(row.app)}`), heading.current);
		},
		[access, t],
	);
	return (
		<Stack align="stretch" className={styles.section} gap="xSmall">
			<RowNote>{t(allowed ? "intro" : "paused")}</RowNote>
			{allowed && !secure && <RowNote>{t("direct")}</RowNote>}
			<section>
				<RowHeading>
					<span ref={heading} tabIndex={-1}>
						{t("yourApps")}
					</span>
				</RowHeading>
				<RowList>
					{allowed && secure && <Connect access={access} />}
					{apps.rows.map((row) => (
						<AppRow
							key={row.app}
							row={row}
							place={place(row.workspace) ?? placeAt(row.workspace, row.workspaceName)}
							revoke={revoke}
							secure={secure}
						/>
					))}
				</RowList>
				{apps.rows.length === 0 && !apps.moreAfter && <RowNote>{t("noApps")}</RowNote>}
				{apps.moreAfter && <More access={access} method="moreApps" />}
			</section>
			{owner && <Policy access={access} allowGuests={allowGuests} />}
			<section>
				<RowHeading>{t("activity")}</RowHeading>
				{activity.rows.length === 0 ? (
					<RowNote>{t("noActivity")}</RowNote>
				) : (
					<RowList>
						{activity.rows.map((row) => (
							<ActivityRow key={row.action} row={row} place={place(row.workspace)} />
						))}
					</RowList>
				)}
				{activity.moreAfter && <More access={access} method="moreActivity" />}
			</section>
		</Stack>
	);
}

function Connect({ access }: { readonly access: Access }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<ActionRow
				data={{ "data-mcp-connect": "" }}
				Icon={AddIcon}
				label={t("connectApp")}
				onChoose={() => sheet.open("connect")}
			/>
			{sheet.isOpen("connect") && <ConnectSheet access={access} close={sheet.close} />}
		</>
	);
}

// Two installations can have the same name. This is the public authorization id, never a credential.
function publicTag(app: AppId) {
	return `#${app.slice(-6)}`;
}

function AppLabel({ row }: { readonly row: ConnectedApp | AppAction }) {
	return (
		<span className={styles.appName}>
			<bdi>{row.label}</bdi> <span className={styles.tag}>{publicTag(row.app)}</span>
		</span>
	);
}

const AppRow = memo(function AppRow({
	row,
	place,
	revoke,
	secure,
}: {
	readonly row: ConnectedApp;
	readonly place: string;
	readonly revoke: (row: ConnectedApp, ctx: Context) => Promise<void>;
	readonly secure: boolean;
}) {
	const { t } = useMessages(messages);
	const name = `${row.label} ${publicTag(row.app)}`;
	const label = t("revokeApp", name);
	return (
		<ValueRow
			data={{ "data-mcp-app": row.app }}
			label={<AppLabel row={row} />}
			description={
				<span className={styles.facts}>
					<span>{row.descendants ? t("below", place) : place}</span>
					<span>{t(row.readOnly ? "readLimit" : "roleLimit", t(row.role))}</span>
					<span>{row.lastUsedAt === NO_TIME ? t("neverUsed") : t("lastUsed", row.lastUsedAt)}</span>
				</span>
			}
			control={
				<>
					{secure && (
						<CopyButton
							aria-label={`${t("copyUrl")} · ${name}`}
							density="default"
							copiedLabel={t("copied")}
							errorLabel={t("copyFailed")}
							value={() => serverUrl(row.workspace)}
						/>
					)}
					<ConfirmPopover
						act={t("revoke")}
						title={t("revokeTitle", name)}
						text={t("revokeHint")}
						onConfirm={(ctx) => revoke(row, ctx)}
						trigger={
							<IconButton aria-label={label} data-mcp-revoke={row.app} title={label} density="default">
								<LogoutIcon />
							</IconButton>
						}
					/>
				</>
			}
		/>
	);
});

function Policy({ access, allowGuests }: { readonly access: Access; readonly allowGuests: boolean }) {
	const { t } = useMessages(messages);
	const change = useAction(access);
	return (
		<section>
			<RowHeading>{t("thisPi")}</RowHeading>
			<RowList>
				<SwitchRow
					data={{ "data-mcp-guests": "" }}
					checked={allowGuests}
					disabled={change.pending}
					label={t("allowGuests")}
					description={t("guestPolicy")}
					onChange={(allow) => change.run((ctx) => access.setAllowGuests({ allow }, ctx))}
				/>
			</RowList>
			<ErrorLine text={change.error} />
		</section>
	);
}

// Each record names the app at the time of the call, even if the person since revoked it.
const ActivityRow = memo(function ActivityRow({
	row,
	place,
}: {
	readonly row: AppAction;
	readonly place: string | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<ValueRow
			data={{ "data-mcp-action": row.app }}
			label={<AppLabel row={row} />}
			description={
				<span className={styles.facts}>
					<code className={styles.code}>{row.tool}</code>
					{place && <span>{place}</span>}
					<span>{t(row.outcome, row.at)}</span>
				</span>
			}
		/>
	);
});

function More({ access, method }: { readonly access: Access; readonly method: "moreApps" | "moreActivity" }) {
	const { t } = useMessages(messages);
	const paging = useAction(access);
	return (
		<>
			<Button
				hierarchy="tertiary"
				disabled={paging.pending}
				onClick={() => paging.run((ctx) => access[method](ctx))}
			>
				{t("loadMore")}
			</Button>
			<ErrorLine text={paging.error} />
		</>
	);
}
