// A configurable model provider's configuration rows in its Settings part (a built-in kind's, the compatible kind's),
// for whoever holds Configure: its address (and a compatible endpoint's API), its headers, the Bearer header, and "Edit
// as JSON". Advanced expands inline, Headers and JSON have their own editors. Read only without `configure` (a
// kept provider's: its file's; a part shown read only): the values shown, nothing to change, no JSON editor. A file's
// header values never reach the page (`set`); an owner's show the variables they read, never their text.

import { Button, Collapsible, Field, Form, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context, MessageData } from "@earendil-works/pi-roam/v1";
import {
	CodeIcon,
	ConfirmPopover,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	InputRow,
	type Owned,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SheetFrame,
	SwitchRow,
	useAction,
	useMessages,
	useMessageText,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { isHttpAddress, schemaProblem } from "./check-config.ts";
import {
	COMPATIBLE_APIS,
	type ConfigRevision,
	type ConnectionPatch,
	type HeaderShown,
	type ProviderConfigView,
} from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import { sameJson } from "./same-json.ts";

/** The Configure members these rows call: each answers the configuration committed. */
export type ConfigAccess = Owned & {
	readonly setConnection: (patch: ConnectionPatch, context: Context) => Promise<ProviderConfigView>;
	readonly setHeader: (
		args: { readonly name: string; readonly value: string | null },
		context: Context,
	) => Promise<ProviderConfigView>;
	readonly replaceConfig: (
		args: { readonly config: Record<string, unknown>; readonly revision: ConfigRevision },
		context: Context,
	) => Promise<ProviderConfigView>;
};

/** A built-in's custom address, a compatible server's address and API, or a route fixed by its sign-in. */
export type RouteChoice = "built-in" | "compatible" | "fixed";

const JSON_SHEET = "json";

/** Advanced connection settings. The owner of the login supplies the key separately. */
export function ConfigRows({
	config,
	configure,
	route,
	keyRow,
}: {
	readonly config: ProviderConfigView;
	readonly configure: ConfigAccess | undefined;
	readonly route: RouteChoice;
	readonly keyRow: ReactNode;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sheet = useSheet();
	const [disclosed, setExpanded] = useState<boolean>();
	const expanded = disclosed ?? (route === "compatible" || config.problems.length > 0);
	const [headers, setHeaders] = useState(false);
	const action = useAction(configure);
	const { baseUrl, api, authHeader } = config.connection;
	return (
		<div className={styles.config} data-providers-config={configure === undefined ? "read" : "configure"}>
			<RowHeading>{t("connection")}</RowHeading>
			<RowList>{keyRow}</RowList>
			{config.problems.map((problem) => (
				<ErrorLine key={problem.at} text={text(problem.message)} />
			))}
			{/* A plain disclosure lets the rows use the full Settings width even on the phone. */}
			<Collapsible.Root open={expanded} onOpenChange={setExpanded}>
				<Collapsible.Trigger
					data-providers-advanced
					render={<Button hierarchy="tertiary" iconEnd={expanded ? <ExpandLessIcon /> : <ExpandMoreIcon />} />}
				>
					{t("advanced")}
				</Collapsible.Trigger>
				<Collapsible.Panel keepMounted>
					<Stack align="stretch" gap="small">
						{route === "fixed" ? (
							<RowNote>{t("checkRadiusRoute")}</RowNote>
						) : configure === undefined ? (
							<RowList>
								<ValueRow
									data={{ "data-providers-address": baseUrl ?? "" }}
									label={t("address")}
									value={baseUrl ?? t("providerDefault")}
								/>
								{route === "compatible" ? (
									<ValueRow
										data={{ "data-providers-api": api ?? "" }}
										label={t("api")}
										value={api ?? t("providerDefault")}
									/>
								) : null}
							</RowList>
						) : (
							<AddressForm compatible={route === "compatible"} config={config} configure={configure} />
						)}
						<RowList>
							<ValueRow
								data={{ "data-providers-headers-open": "" }}
								label={t("headers")}
								onChoose={() => setHeaders(true)}
								value={String(config.headers.length)}
							/>
							<SwitchRow
								checked={authHeader === true}
								data={{ "data-providers-bearer": authHeader === true ? "on" : "off" }}
								description={t("bearerHeaderHint")}
								disabled={action.pending}
								label={t("bearerHeader")}
								onChange={
									configure === undefined
										? undefined
										: (on) =>
												void action.run((ctx) =>
													configure.setConnection({ authHeader: on ? true : null }, ctx),
												)
								}
							/>
							{configure === undefined ? null : (
								<ValueRow
									data={{ "data-providers-json-open": "" }}
									label={t("editAsJson")}
									onChoose={() => sheet.open(JSON_SHEET)}
								/>
							)}
						</RowList>
						<ErrorLine text={action.error} />
					</Stack>
				</Collapsible.Panel>
			</Collapsible.Root>
			{headers ? (
				<RowSheet
					Icon={CodeIcon}
					title={t("headers")}
					line={null}
					data={{ "data-providers-headers-sheet": "" }}
					onClose={() => setHeaders(false)}
				>
					{() => (
						<HeadersForm
							headers={config.headers}
							edit={configure === undefined ? undefined : { kind: "plain", configure }}
						/>
					)}
				</RowSheet>
			) : null}
			{sheet.isOpen(JSON_SHEET) && configure !== undefined ? (
				<SheetFrame onClose={sheet.close} title={t("editAsJson")}>
					<JsonForm config={config} configure={configure} onDone={sheet.close} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** A compatible endpoint's address and API describe a single route. Never submit one without the other. */
function AddressForm({
	config,
	configure,
	compatible,
}: {
	readonly config: ProviderConfigView;
	readonly configure: ConfigAccess;
	readonly compatible: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction(configure);
	const [address, setAddress] = useState<string>();
	const [api, setApi] = useState<string>();
	const saved = config.connection;
	const savedAddress = saved.baseUrl ?? "";
	const savedApi = saved.api ?? COMPATIBLE_APIS[0];
	const shown = address ?? savedAddress;
	const typed = shown.trim();
	const selected = api ?? savedApi;
	// A reverted field follows the live configuration again, even while the other field is being edited.
	if (address !== undefined && typed === savedAddress) setAddress(undefined);
	if (api !== undefined && api === savedApi) setApi(undefined);
	const dirty = typed !== savedAddress || (compatible && selected !== savedApi);
	// A compatible configuration can supply the URL per model instead.
	const invalid =
		compatible &&
		(typed !== ""
			? !isHttpAddress(typed)
			: config.models.length === 0 || config.models.some((model) => !model.baseUrl));
	const save = async () => {
		if (!dirty || invalid || action.pending) return;
		const patch: ConnectionPatch = { baseUrl: typed === "" ? null : typed, ...(compatible ? { api: selected } : {}) };
		const done = await action.run((ctx) => configure.setConnection(patch, ctx));
		if (done.kind === "done") {
			setAddress(undefined);
			setApi(undefined);
		}
	};
	return (
		<Form aria-label={t("address")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="small">
				<div inert={action.pending}>
					<RowList>
						<InputRow
							data={{ "data-providers-address": saved.baseUrl ?? "", "data-providers-address-field": "" }}
							label={t("address")}
							onChange={setAddress}
							placeholder={compatible ? "http://localhost:11434/v1" : t("providerDefault")}
							value={shown}
						/>
						{compatible ? (
							<PickRow
								presentation="dropdown"
								data={{ "data-providers-api": saved.api ?? "", "data-providers-api-pick": selected }}
								label={t("api")}
								onPick={setApi}
								options={COMPATIBLE_APIS.map((value) => ({ value, label: value }))}
								value={selected}
							/>
						) : null}
					</RowList>
				</div>
				<RowNote>{t(compatible ? "addressHintCompatible" : "addressHint")}</RowNote>
				<ErrorLine text={invalid ? t("checkAddress") : action.error} />
				<Stack align="end">
					<Button type="submit" data-providers-address-save disabled={!dirty || invalid} pending={action.pending}>
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}

type HeaderEdit =
	| { kind: "plain"; configure: ConfigAccess }
	| { kind: "reference"; write: (name: string, value: string | null, ctx: Context) => Promise<void> };

/** One name/value draft for plain headers or the owner's command and variable references. */
export function HeadersForm({
	headers,
	edit,
}: {
	readonly headers: readonly HeaderShown[];
	readonly edit: HeaderEdit | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit?.kind === "plain" ? edit.configure : undefined);
	const [name, setName] = useState("");
	const [value, setValue] = useState("");
	const typed = name.trim();
	const chosen = headers.find((header) => header.name.toLowerCase() === typed.toLowerCase());
	const reference = edit?.kind === "reference";
	const next = reference ? value.trim() : value;
	const dirty =
		typed !== "" &&
		(!reference || next !== "") &&
		(chosen?.kind !== "plain" || chosen.name !== typed || chosen.value !== next);
	const write = async (to: string | null, ctx: Context) => {
		if (edit === undefined) return;
		if (edit.kind === "plain") await edit.configure.setHeader({ name: typed, value: to }, ctx);
		else await edit.write(typed, to, ctx);
		setName("");
		setValue("");
	};
	return (
		<Stack align="stretch" gap="small">
			{headers.length === 0 ? <Text>{t("noHeaders")}</Text> : null}
			<RowList>
				{headers.map((header) => (
					<ValueRow
						key={header.name}
						data={
							reference
								? { "data-providers-header-value-row": header.name }
								: { "data-providers-header": header.name }
						}
						label={header.name}
						onChoose={
							edit === undefined || header.kind !== "plain" || action.pending
								? undefined
								: () => {
										setName(header.name);
										setValue(header.value);
									}
						}
						value={<HeaderValue header={header} />}
					/>
				))}
			</RowList>
			{edit === undefined ? null : (
				<Form
					aria-label={t(reference ? "headerValues" : "headers")}
					onFormSubmit={() => {
						if (dirty && !action.pending) void action.run((ctx) => write(next, ctx));
					}}
				>
					<Stack align="stretch" gap="small">
						<div inert={action.pending}>
							<RowList>
								<InputRow
									data={
										reference
											? { "data-providers-header-value-name": "" }
											: { "data-providers-header-name": "" }
									}
									label={t("headerName")}
									onChange={setName}
									value={name}
								/>
								<InputRow
									data={
										reference
											? { "data-providers-header-value-text": "" }
											: { "data-providers-header-value": "" }
									}
									label={t("headerValue")}
									onChange={setValue}
									placeholder={reference ? "!cat /run/secrets/token" : undefined}
									value={value}
								/>
							</RowList>
						</div>
						<ErrorLine text={action.error} />
						<Stack align="end">
							<Stack direction="row" gap="xSmall">
								{chosen?.kind === "plain" ? (
									<ConfirmPopover
										title={t("removeHeader")}
										act={t("removeHeader")}
										text={t("removeHeaderHint", chosen.name)}
										trigger={
											<Button
												semantic="negative"
												hierarchy="secondary"
												disabled={action.pending}
												{...(reference
													? { "data-providers-header-value-remove": "" }
													: { "data-providers-header-remove": "" })}
											>
												{t("removeHeader")}
											</Button>
										}
										onConfirm={(ctx) => write(null, ctx)}
									/>
								) : null}
								<Button
									type="submit"
									disabled={!dirty}
									pending={action.pending}
									{...(reference
										? { "data-providers-header-value-save": "" }
										: { "data-providers-header-save": "" })}
								>
									{t("save")}
								</Button>
							</Stack>
						</Stack>
					</Stack>
				</Form>
			)}
		</Stack>
	);
}

/** What a header holds, as Configure sees it: never a file's value nor an owner's text. */
function HeaderValue({ header }: { readonly header: HeaderShown }) {
	const { t } = useMessages(messages);
	switch (header.kind) {
		case "plain":
			return header.value;
		case "config-value":
			return header.command
				? t("fromCommand")
				: t(
						"fromVariables",
						header.variables.map((name) => `$${name}`),
					);
		case "set":
			return t("headerSet");
	}
}

/**
 * The configuration as pi's provider entry (its connection, custom models with their plain headers, overrides), edited
 * as text: checked as typed against pi's entry (the key and the provider's headers have rows of their own), saved
 * whole at the revision it was opened at (a change meanwhile is refused: reload).
 */
function JsonForm({
	config,
	configure,
	onDone,
}: {
	readonly config: ProviderConfigView;
	readonly configure: ConfigAccess;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const action = useAction(configure);
	const [initial] = useState(() => entryOfView(config));
	const [draft, setDraft] = useState(() => JSON.stringify(initial, null, 2));
	// The revision the draft was opened at: a save over a change made meanwhile is refused, never applied over it.
	const [opened] = useState(config.revision);
	const checked = useMemo(() => checkedEntry(draft), [draft]);
	return (
		<Stack align="stretch" gap="small">
			<Field.Root>
				<Field.Label>{t("editAsJsonHint")}</Field.Label>
				<TextArea
					data-providers-json=""
					monospace
					readOnly={action.pending}
					onValueChange={(value: string) => setDraft(value)}
					rows={14}
					spellCheck={false}
					value={draft}
				/>
			</Field.Root>
			{checked.kind === "ok" ? null : (
				<div data-providers-json-problem="">
					<ErrorLine text={checked.kind === "not-json" ? t("notJson", checked.text) : text(checked.message)} />
				</div>
			)}
			<Stack align="end">
				<Button
					data-providers-json-save=""
					disabled={checked.kind !== "ok" || sameJson(initial, checked.config)}
					pending={action.pending}
					onClick={async () => {
						if (checked.kind !== "ok") return;
						const entry = checked.config;
						const done = await action.run((ctx) =>
							configure.replaceConfig({ config: entry, revision: opened }, ctx),
						);
						if (done.kind === "done") onDone();
					}}
				>
					{t("save")}
				</Button>
			</Stack>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Configuration `config` as pi's provider entry, without the key and the provider's headers. */
function entryOfView(config: ProviderConfigView): Record<string, unknown> {
	return {
		...config.connection,
		...(config.models.length > 0 ? { models: config.models } : {}),
		...(Object.keys(config.modelOverrides).length > 0 ? { modelOverrides: config.modelOverrides } : {}),
	};
}

/** What the JSON editor's text is: an entry to save, or why not (JSON's own words, or the check's message). */
type CheckedEntry =
	| { readonly kind: "ok"; readonly config: Record<string, unknown> }
	| { readonly kind: "not-json"; readonly text: string }
	| { readonly kind: "refused"; readonly message: MessageData };

/** Text `draft` checked as the server will: JSON, an object, no key, `oauth` or provider headers, pi's entry. */
function checkedEntry(draft: string): CheckedEntry {
	let parsed: unknown;
	try {
		parsed = JSON.parse(draft);
	} catch (error) {
		// JSON.parse throws a SyntaxError: its words say where.
		return { kind: "not-json", text: (error as SyntaxError).message };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return { kind: "refused", message: messages.message("jsonNotObject") };
	}
	// An object, just checked; its values JSON's.
	const entry = parsed as Record<string, unknown>;
	if (Object.hasOwn(entry, "apiKey") || Object.hasOwn(entry, "oauth") || Object.hasOwn(entry, "headers")) {
		return { kind: "refused", message: messages.message("checkAppKeys") };
	}
	const problem = schemaProblem(entry);
	return problem === undefined ? { kind: "ok", config: entry } : { kind: "refused", message: problem };
}
