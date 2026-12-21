// Grant a client access, then show its token only in this opening of the sheet.

import { Button, CopyButton, Input, Stack } from "@earendil-works/elanor-react";
import {
	compareNames,
	matchesWords,
	PI_WORKSPACE,
	type RolePlaceRow,
	RUNGS,
	type Rung,
	reaches,
	viewer,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ChoiceRow,
	ErrorLine,
	KeyboardArrowDownIcon,
	NotAvailable,
	PickerShell,
	PickRow,
	type PlainAccess,
	RowList,
	RowNote,
	SearchField,
	SheetFrame,
	SwitchRow,
	useAction,
	useKindIcon,
	useMessages,
	useNames,
	useRolePlaces,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./connected-apps.module.css";
import { APP_NAME_MAX, type AppGrant, type ConnectedApps } from "./contract.ts";
import { messages } from "./messages.ts";
import { roamMcpPlugin } from "./plugin.ts";

/** The client contacts this Pi directly, without a page link base, a fragment or a token in the URL. */
export function serverUrl(workspace: WorkspaceId): string {
	return new URL(roamMcpPlugin.route(`mcp/${encodeURIComponent(workspace)}`), location.origin).href;
}

type Setup = { readonly label: string; readonly workspace: WorkspaceId; readonly token: string };

/** The token lives in this sheet only. Leaving it, including Back, discards the result and any pending request. */
export function ConnectSheet({
	access,
	close,
}: {
	readonly access: PlainAccess<typeof ConnectedApps>;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const [setup, setSetup] = useState<Setup>();
	const action = useAction(access);
	const pending = useRef<AbortController | undefined>(undefined);
	useLayoutEffect(() => () => pending.current?.abort(), []);
	const connect = (grant: AppGrant) =>
		action.run(async (ctx) => {
			const abort = new AbortController();
			pending.current = abort;
			const { token } = await access.connect(grant, withAbortSignal(abort.signal, ctx));
			if (!abort.signal.aborted) setSetup({ label: grant.label, workspace: grant.workspace, token });
		});
	return (
		<SheetFrame onClose={close} title={setup ? t("setup", setup.label) : t("connectTitle")}>
			{setup ? <Instructions setup={setup} close={close} /> : <Grant connect={connect} pending={action.pending} />}
			<ErrorLine text={action.error} />
		</SheetFrame>
	);
}

type GrantProps = { readonly connect: (grant: AppGrant) => void; readonly pending: boolean };

function Grant(props: GrantProps) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(PI_WORKSPACE, {});
	switch (places.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={places.error} />;
		case "ready":
			return places.rows.length ? <Form {...props} rows={places.rows} /> : <RowNote>{t("noWorkspaces")}</RowNote>;
	}
}

function Form({ rows, pending, connect }: GrantProps & { readonly rows: readonly RolePlaceRow[] }) {
	const { t } = useMessages(messages);
	const [label, setLabel] = useState("");
	const [workspace, setWorkspace] = useState<WorkspaceId>();
	const [role, setRole] = useState<Rung>(viewer);
	const [readOnly, setReadOnly] = useState(true);
	const [descendants, setDescendants] = useState(false);
	const names = useNames();
	// Never silently choose a workspace, especially Global, if the one picked disappears.
	const selected = rows.find((row) => row.workspace === workspace);
	const maximum = selected?.role ?? viewer;
	if (!reaches(maximum, role)) setRole(viewer);
	const choose = (next: WorkspaceId) => {
		if (next === workspace) return;
		setWorkspace(next);
		setRole(viewer);
		setReadOnly(true);
		setDescendants(false);
	};
	const submit = () => {
		if (selected && label.trim())
			connect({ label: label.trim(), workspace: selected.workspace, role, readOnly, descendants });
	};
	return (
		<Stack align="stretch" gap="medium">
			<RowNote>{t("limit")}</RowNote>
			<RowList>
				<ValueRow
					label={t("appName")}
					control={
						<Input
							aria-label={t("appName")}
							className={styles.name}
							autoComplete="off"
							data-mcp-name=""
							maxLength={APP_NAME_MAX}
							onValueChange={setLabel}
							readOnly={pending}
							value={label}
						/>
					}
				/>
				<ValueRow
					label={t("workspace")}
					control={
						<PickerShell
							title={t("workspace")}
							align="end"
							trigger={
								<Button
									data-mcp-workspaces=""
									disabled={pending}
									hierarchy="tertiary"
									iconEnd={<KeyboardArrowDownIcon />}
								>
									<span className={styles.chosen}>
										{selected ? names.place(selected.kind, selected.name) : t("chooseWorkspace")}
									</span>
								</Button>
							}
						>
							{(close) => (
								<Places
									rows={rows}
									selected={selected}
									choose={(next) => {
										choose(next);
										close();
									}}
								/>
							)}
						</PickerShell>
					}
				/>
				<PickRow
					data={{ "data-mcp-role": "" }}
					label={t("role")}
					onPick={setRole}
					options={RUNGS.filter((value) => reaches(maximum, value)).map((value) => ({ value, label: t(value) }))}
					pending={pending}
					presentation="dropdown"
					value={role}
				/>
				<SwitchRow
					data={{ "data-mcp-read-only": "" }}
					checked={readOnly}
					disabled={pending}
					onChange={setReadOnly}
					label={t("readOnly")}
					description={t("readOnlyHint")}
				/>
				<SwitchRow
					data={{ "data-mcp-below": "" }}
					checked={descendants}
					disabled={pending}
					onChange={setDescendants}
					label={t("descendants")}
				/>
			</RowList>
			<Button
				className={styles.submit}
				data-mcp-grant=""
				disabled={!selected || !label.trim()}
				onClick={submit}
				pending={pending}
			>
				{t("connect")}
			</Button>
		</Stack>
	);
}

function Places({
	rows,
	selected,
	choose,
}: {
	readonly rows: readonly RolePlaceRow[];
	readonly selected: RolePlaceRow | undefined;
	readonly choose: (workspace: WorkspaceId) => void;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const names = useNames();
	const icon = useKindIcon();
	const options = useMemo(
		() =>
			rows
				.map((row) => ({
					...row,
					name: names.place(row.kind, row.name),
					above: row.path
						.slice(1, -1)
						.map((part) => part.name)
						.join(" › "),
				}))
				.sort(compareNames),
		[rows, names],
	);
	const shown = options.filter((row) => matchesWords(`${row.above} ${row.name}`, query));
	return (
		<Stack align="stretch" gap="small">
			<SearchField placeholder={t("searchWorkspaces")} value={query} onChange={setQuery} />
			{!shown.length && <RowNote>{t("noMatches")}</RowNote>}
			<RowList>
				{shown.map((row) => (
					<ChoiceRow
						key={row.workspace}
						data={{ "data-mcp-workspace": row.workspace }}
						Icon={icon(row.kind)}
						name={row.name}
						description={row.above || undefined}
						end={row.workspace === selected?.workspace ? <CheckIcon /> : t(row.role)}
						onChoose={() => choose(row.workspace)}
					/>
				))}
			</RowList>
		</Stack>
	);
}

function Instructions({ setup, close }: { readonly setup: Setup; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const url = serverUrl(setup.workspace);
	// The Connect button has just left the sheet. Continue keyboard navigation at the first setup step.
	const first = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => first.current?.focus({ preventScroll: true }), []);
	return (
		<Stack align="stretch" gap="small">
			<RowNote>{t("instructions")}</RowNote>
			<RowNote>{t("direct")}</RowNote>
			<RowList>
				<ValueRow
					label={t("serverUrl")}
					description={
						<code className={styles.code} data-mcp-url="">
							{url}
						</code>
					}
					control={
						<CopyButton
							ref={first}
							aria-label={t("copyUrl")}
							density="default"
							copiedLabel={t("copied")}
							errorLabel={t("copyFailed")}
							data-mcp-copy-url=""
							value={url}
						/>
					}
				/>
				<ValueRow
					label={t("token")}
					description={
						<code className={styles.code} data-mcp-token="">
							{setup.token}
						</code>
					}
					control={
						<CopyButton
							aria-label={t("copyToken")}
							density="default"
							copiedLabel={t("copied")}
							errorLabel={t("copyFailed")}
							data-mcp-copy-token=""
							value={() => setup.token}
						/>
					}
				/>
			</RowList>
			<RowNote>{t("once")}</RowNote>
			<Button className={styles.submit} data-mcp-done="" onClick={close}>
				{t("done")}
			</Button>
		</Stack>
	);
}
