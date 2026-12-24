// How an MCP server is reached, as rows a person fills in; shared by the Make form and the Settings part. A service of
// `services.ts` is a choice of its own beside a web address, its address filled in (one typed shows as that choice):
// it signs in with the person's own app alone, and its walkthrough registers the return address. Any other web address
// may sign in with the person's own app: its client ID, its secret (`ClientSecretRow`, the caller's to keep: it is
// never part of the draft) and its return port, with the return address to register with the service under them.

import { Button, CopyButton } from "@earendil-works/elanor-react";
import { InputRow, PickRow, RowList, RowNote, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo } from "react";
import type { McpTransport } from "./contract.ts";
import { messages } from "./messages.ts";
import { SERVICES, serviceOf } from "./services.ts";
import {
	atOtherService,
	draftOf,
	ownApp,
	returnAddressOf,
	serviceOfDraft,
	type TransportDraft,
} from "./transport-draft.ts";

/**
 * The rows (see the file's head); `secret`: the row of the own app's secret; `onOtherService`: another service was
 * picked, which takes the app named with it, so the secret typed for it goes too; `clientIdAbove`: the walkthrough
 * above has the client ID's field, so there is none here.
 */
export function TransportFields({
	value,
	onChange,
	secret,
	onOtherService,
	clientIdAbove = false,
}: {
	readonly value: TransportDraft;
	readonly onChange: (next: TransportDraft) => void;
	readonly secret: ReactNode;
	readonly onOtherService: () => void;
	readonly clientIdAbove?: boolean;
}) {
	const { t } = useMessages(messages);
	const service = serviceOfDraft(value);
	const own = ownApp(value);
	const options = useMemo(
		() => [
			{ value: "http" as const, label: t("http") },
			...SERVICES.map(({ id, name }) => ({ value: id, label: name })),
			{ value: "stdio" as const, label: t("stdio") },
		],
		[t],
	);
	const pick = (picked: (typeof options)[number]["value"]) => {
		if (picked === "stdio") return onChange({ ...value, kind: picked });
		// By the address, which stays while a program is picked in between.
		const before = serviceOf(value.url.trim());
		const chosen = SERVICES.find(({ id }) => id === picked);
		if (chosen === before) return onChange({ ...value, kind: "http" });
		onOtherService();
		onChange(atOtherService(value, chosen?.url ?? ""));
	};
	const apps = useMemo(
		() => [
			{ value: "automatic" as const, label: t("signInAppAutomatic") },
			{ value: "own" as const, label: t("signInAppOwn") },
		],
		[t],
	);
	return (
		<>
			<RowList data={{ "data-mcp-transport": value.kind }}>
				<PickRow
					data={{ "data-mcp-kind": "" }}
					label={t("connectsThrough")}
					onPick={pick}
					options={options}
					presentation="dropdown"
					value={service?.id ?? value.kind}
				/>
				{value.kind === "http" ? (
					<>
						<InputRow
							data={{ "data-mcp-url": "" }}
							label={t("url")}
							onChange={(url) => onChange({ ...value, url })}
							placeholder={t("urlPlaceholder")}
							value={value.url}
						/>
						<PickRow
							data={{ "data-mcp-app": "" }}
							label={t("signInApp")}
							// A service that registers no client takes no other than the person's own.
							{...(service === undefined
								? { onPick: (app: "automatic" | "own") => onChange({ ...value, own: app === "own" }) }
								: {})}
							options={apps}
							presentation="dropdown"
							value={own ? "own" : "automatic"}
						/>
						{own ? (
							<>
								{clientIdAbove ? null : (
									<InputRow
										data={{ "data-mcp-client-id": "" }}
										label={t("clientId")}
										onChange={(clientId) => onChange({ ...value, clientId })}
										placeholder={t("clientIdPlaceholder")}
										value={value.clientId}
									/>
								)}
								{secret}
								<InputRow
									data={{ "data-mcp-port": "" }}
									label={t("returnPort")}
									onChange={(port) => onChange({ ...value, port })}
									placeholder={t("returnPortPlaceholder")}
									value={value.port}
								/>
							</>
						) : null}
					</>
				) : (
					<>
						<InputRow
							data={{ "data-mcp-command": "" }}
							label={t("command")}
							onChange={(command) => onChange({ ...value, command })}
							placeholder={t("commandPlaceholder")}
							value={value.command}
						/>
						<InputRow
							data={{ "data-mcp-folder": "" }}
							label={t("folder")}
							onChange={(folder) => onChange({ ...value, folder })}
							placeholder={t("folderPlaceholder")}
							value={value.folder}
						/>
					</>
				)}
			</RowList>
			{value.kind === "stdio" ? <RowNote>{t("stdioLine")}</RowNote> : null}
			{own && service === undefined ? <ReturnAddress port={value.port} /> : null}
		</>
	);
}

/** How `transport` reaches the server, as values (see the file's head); `secret`: the row of the own app's secret. */
export function TransportRows({ transport, secret }: { readonly transport: McpTransport; readonly secret: ReactNode }) {
	const { t } = useMessages(messages);
	const shown = draftOf(transport);
	const service = serviceOfDraft(shown);
	return (
		<>
			<RowList data={{ "data-mcp-transport": shown.kind }}>
				<ValueRow label={t("connectsThrough")} value={service?.name ?? t(shown.kind)} />
				{shown.kind === "http" ? (
					<>
						<ValueRow data={{ "data-mcp-url": "" }} label={t("url")} value={shown.url} />
						{shown.own ? (
							<>
								<ValueRow data={{ "data-mcp-client-id": "" }} label={t("clientId")} value={shown.clientId} />
								<ValueRow
									data={{ "data-mcp-port": "" }}
									label={t("returnPort")}
									value={shown.port === "" ? t("returnPortPlaceholder") : shown.port}
								/>
								{secret}
							</>
						) : null}
					</>
				) : (
					<>
						<ValueRow data={{ "data-mcp-command": "" }} label={t("command")} value={shown.command} />
						<ValueRow
							data={{ "data-mcp-folder": "" }}
							label={t("folder")}
							value={shown.folder === "" ? t("folderPlaceholder") : shown.folder}
						/>
					</>
				)}
			</RowList>
			{shown.own && service === undefined ? <ReturnAddress port={shown.port} /> : null}
		</>
	);
}

/**
 * The own app's secret, typed masked and never shown again: `value`, what is typed now; `placeholder`, whether one is
 * kept; with `onRemove`, a control taking the kept one out.
 */
export function ClientSecretRow({
	value,
	placeholder,
	onChange,
	onRemove,
}: {
	readonly value: string;
	readonly placeholder: string;
	readonly onChange: (secret: string) => void;
	readonly onRemove?: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<InputRow
			data={{ "data-mcp-client-secret": "" }}
			end={
				onRemove === undefined ? undefined : (
					<Button
						data-mcp-client-secret-remove=""
						density="compact"
						hierarchy="tertiary"
						onClick={onRemove}
						type="button"
					>
						{t("clientSecretRemove")}
					</Button>
				)
			}
			label={t("clientSecret")}
			onChange={onChange}
			placeholder={placeholder}
			secret
			value={value}
		/>
	);
}

/** The return address to register with the own app, for the return port as typed (`port`), to copy. */
function ReturnAddress({ port }: { readonly port: string }) {
	const { t } = useMessages(messages);
	const { address, exact } = returnAddressOf(port);
	return (
		<RowNote
			data={{ "data-mcp-return-address": address }}
			end={
				<CopyButton
					aria-label={t("returnAddressCopy")}
					copiedLabel={t("copied")}
					density="compact"
					value={address}
				/>
			}
		>
			{t(exact ? "returnAddress" : "returnAddressAnyPort", address)}
		</RowNote>
	);
}
