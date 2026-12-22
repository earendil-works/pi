// Grant a client access, then show its token only in this opening of the sheet.

import { Button, CopyButton, Input, Stack } from "@earendil-works/elanor-react";
import {
	compareNames,
	matches,
	PI_WORKSPACE,
	type RolePlaceRow,
	RUNGS,
	type Rung,
	reaches,
	viewer,
	type WorkspaceId,
	withAbortSignal,
	wordsOf,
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

type Setup = Pick<AppGrant, "label" | "workspace"> & { readonly token: string };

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
	const pending = useRef<AbortController>(undefined);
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

function Grant({ connect, pending }: { readonly connect: (grant: AppGrant) => void; readonly pending: boolean }) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(PI_WORKSPACE, {});
	const [label, setLabel] = useState("");
	const [workspace, setWorkspace] = useState<WorkspaceId>();
	const [role, setRole] = useState<Rung>(viewer);
	const [readOnly, setReadOnly] = useState(true);
	const [descendants, setDescendants] = useState(false);
	const names = useNames();
	if (places.kind === "loading") return null;
	if (places.kind === "unavailable") return <NotAvailable />;
	if (places.kind === "failed") return <ErrorLine text={places.error} />;

	// Never silently choose a workspace, especially Global, if the one picked disappears.
	const selected = places.rows.find((row) => row.workspace === workspace);
	const maximum = selected?.role ?? viewer;
	if (!reaches(maximum, role)) setRole(viewer);
	const choose = (next: WorkspaceId | undefined) => {
		if (next === workspace) return;
		setWorkspace(next);
		setRole(viewer);
		setReadOnly(true);
		setDescendants(false);
	};
	if (workspace && !selected) choose(undefined);
	if (!places.rows.length) return <RowNote>{t("noWorkspaces")}</RowNote>;
	const trigger = (
		<Button data-mcp-workspaces="" disabled={pending} hierarchy="tertiary" iconEnd={<KeyboardArrowDownIcon />}>
			<span className={styles.chosen}>
				{selected ? names.place(selected.kind, selected.name) : t("chooseWorkspace")}
			</span>
		</Button>
	);
	const picker = (
		<PickerShell title={t("workspace")} align="end" trigger={trigger}>
			{(close) => <Places rows={places.rows} selected={workspace} choose={choose} close={close} />}
		</PickerShell>
	);
	const name = label.trim();
	const submit = () => {
		if (selected && name) connect({ label: name, workspace: selected.workspace, role, readOnly, descendants });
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
				<ValueRow label={t("workspace")} control={picker} />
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
				disabled={!selected || !name}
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
	close,
}: {
	readonly rows: readonly RolePlaceRow[];
	readonly selected: WorkspaceId | undefined;
	readonly choose: (workspace: WorkspaceId) => void;
	readonly close: () => void;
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
	const words = wordsOf(query);
	const shown = words.length ? options.filter((row) => matches(`${row.above} ${row.name}`, words)) : options;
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
						end={row.workspace === selected ? <CheckIcon /> : t(row.role)}
						onChoose={() => {
							choose(row.workspace);
							close();
						}}
					/>
				))}
			</RowList>
		</Stack>
	);
}

function Instructions({ setup, close }: { readonly setup: Setup; readonly close: () => void }) {
	const { t } = useMessages(messages);
	// The Connect button has just left the sheet. Continue keyboard navigation at the first setup step.
	const first = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => first.current?.focus({ preventScroll: true }), []);
	const fields = [
		{ key: "url", label: t("serverUrl"), copy: t("copyUrl"), value: serverUrl(setup.workspace), ref: first },
		{ key: "token", label: t("token"), copy: t("copyToken"), value: setup.token },
	];
	return (
		<Stack align="stretch" gap="small">
			<RowNote>{t("instructions")}</RowNote>
			<RowNote>{t("direct")}</RowNote>
			<RowList>
				{fields.map(({ key, label, copy, value, ref }) => (
					<ValueRow
						key={key}
						label={label}
						description={
							<code className={styles.code} data-mcp-value={key}>
								{value}
							</code>
						}
						control={
							<CopyButton
								ref={ref}
								aria-label={copy}
								density="default"
								copiedLabel={t("copied")}
								errorLabel={t("copyFailed")}
								data-mcp-copy={key}
								value={() => value}
							/>
						}
					/>
				))}
			</RowList>
			<RowNote>{t("once")}</RowNote>
			<Button className={styles.submit} data-mcp-done="" onClick={close}>
				{t("done")}
			</Button>
		</Stack>
	);
}
