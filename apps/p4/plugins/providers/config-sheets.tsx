// A configurable model provider's configuration rows in its Settings part (a built-in kind's, the compatible kind's),
// for whoever holds Configure, under "Connection" after the key's row the part gives: its address (and a compatible
// endpoint's API), its headers, the Bearer header, and "Edit as JSON". Each opens a sheet of its own (full height on a
// phone, Back closes it). Read only without `configure` (a kept provider's: its file's; a part shown read only): the
// values shown, nothing to change, no JSON editor. A file's header values never reach the page (`set`); an owner's show
// the variables they read, never their text.

import { Button, Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context, MessageData } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	InputRow,
	type Owned,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	SwitchRow,
	useAction,
	useMessages,
	useMessageText,
	useSheet,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { schemaProblem } from "./check-config.ts";
import {
	COMPATIBLE_APIS,
	type ConfigRevision,
	type ConnectionPatch,
	type HeaderShown,
	type ProviderConfigView,
} from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";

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

/** The sheets these rows open. */
const ADDRESS_SHEET = "address";
const HEADERS_SHEET = "headers";
const JSON_SHEET = "json";

/** The configuration rows: see the file's head. `compatible`: a compatible endpoint (its API is shown and set). */
export function ConfigRows({
	config,
	configure,
	compatible,
	keyRow,
}: {
	readonly config: ProviderConfigView;
	readonly configure: ConfigAccess | undefined;
	readonly compatible: boolean;
	readonly keyRow: ReactNode;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sheet = useSheet();
	const action = useAction(configure);
	const { baseUrl, api, authHeader } = config.connection;
	return (
		<div className={styles.config} data-providers-config={configure === undefined ? "read" : "configure"}>
			<RowHeading>{t("connection")}</RowHeading>
			<RowList>
				{keyRow}
				<ValueRow
					data={{ "data-providers-address": baseUrl ?? "" }}
					label={t("address")}
					onChoose={configure === undefined ? undefined : () => sheet.open(ADDRESS_SHEET)}
					value={baseUrl ?? t("providerDefault")}
				/>
				{compatible ? (
					<ValueRow
						data={{ "data-providers-api": api ?? "" }}
						label={t("api")}
						value={api ?? t("providerDefault")}
					/>
				) : null}
				<ValueRow
					data={{ "data-providers-headers-open": "" }}
					label={t("headers")}
					onChoose={() => sheet.open(HEADERS_SHEET)}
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
							: (on) => void action.run((ctx) => configure.setConnection({ authHeader: on ? true : null }, ctx))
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
			{config.problems.map((problem) => (
				<ErrorLine key={problem.at} text={text(problem.message)} />
			))}
			<ErrorLine text={action.error} />
			{sheet.isOpen(ADDRESS_SHEET) && configure !== undefined ? (
				<SheetFrame onClose={sheet.close} title={t("address")}>
					<AddressForm compatible={compatible} config={config} configure={configure} onDone={sheet.close} />
				</SheetFrame>
			) : null}
			{sheet.isOpen(HEADERS_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("headers")}>
					<HeadersForm configure={configure} headers={config.headers} />
				</SheetFrame>
			) : null}
			{sheet.isOpen(JSON_SHEET) && configure !== undefined ? (
				<SheetFrame onClose={sheet.close} title={t("editAsJson")}>
					<JsonForm config={config} configure={configure} onDone={sheet.close} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The address (empty: the provider's own) and a compatible endpoint's API; Save sets both, then closes. */
function AddressForm({
	config,
	configure,
	compatible,
	onDone,
}: {
	readonly config: ProviderConfigView;
	readonly configure: ConfigAccess;
	readonly compatible: boolean;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(configure);
	const [address, setAddress] = useState(config.connection.baseUrl ?? "");
	const [api, setApi] = useState(config.connection.api ?? COMPATIBLE_APIS[0]);
	const save = async () => {
		const typed = address.trim();
		const patch: ConnectionPatch = {
			baseUrl: typed === "" ? null : typed,
			...(compatible ? { api } : {}),
		};
		const done = await action.run((ctx) => configure.setConnection(patch, ctx));
		if (done.kind === "done") onDone();
	};
	return (
		<Stack gap="small">
			<RowList>
				<InputRow
					data={{ "data-providers-address-field": "" }}
					label={t("address")}
					onChange={setAddress}
					onSubmit={() => void save()}
					placeholder={compatible ? "http://localhost:11434/v1" : t("providerDefault")}
					value={address}
				/>
				{compatible ? (
					<PickRow
						data={{ "data-providers-api-pick": api }}
						label={t("api")}
						onPick={setApi}
						options={COMPATIBLE_APIS.map((value) => ({ value, label: value }))}
						value={api}
					/>
				) : null}
			</RowList>
			<RowNote>{t(compatible ? "addressHintCompatible" : "addressHint")}</RowNote>
			<div>
				<Button data-providers-address-save="" disabled={action.pending} onClick={() => void save()}>
					{t("save")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/**
 * The headers, each its name and what it holds: a plain one's value, an owner's variables or command, a file's "set".
 * With Configure, a plain header is chosen to change or remove it, and one is added by name and value.
 */
function HeadersForm({
	headers,
	configure,
}: {
	readonly headers: readonly HeaderShown[];
	readonly configure: ConfigAccess | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(configure);
	const [name, setName] = useState("");
	const [value, setValue] = useState("");
	const chosen = headers.find((header) => header.name.toLowerCase() === name.trim().toLowerCase());
	const write = async (to: string | null) => {
		if (configure === undefined) return;
		const done = await action.run((ctx) => configure.setHeader({ name: name.trim(), value: to }, ctx));
		if (done.kind !== "done") return;
		setName("");
		setValue("");
	};
	return (
		<Stack gap="small">
			{headers.length === 0 ? <Text>{t("noHeaders")}</Text> : null}
			<RowList>
				{headers.map((header) => (
					<ValueRow
						data={{ "data-providers-header": header.name }}
						key={header.name}
						label={header.name}
						onChoose={
							configure === undefined || header.kind !== "plain"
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
			{configure === undefined ? null : (
				<>
					<RowList>
						<InputRow
							data={{ "data-providers-header-name": "" }}
							label={t("headerName")}
							onChange={setName}
							value={name}
						/>
						<InputRow
							data={{ "data-providers-header-value": "" }}
							label={t("headerValue")}
							onChange={setValue}
							onSubmit={() => void write(value)}
							value={value}
						/>
					</RowList>
					<Stack direction="row" gap="xSmall">
						<Button
							data-providers-header-save=""
							disabled={action.pending || name.trim() === ""}
							onClick={() => void write(value)}
						>
							{t("save")}
						</Button>
						{chosen?.kind === "plain" ? (
							<Button
								data-providers-header-remove=""
								disabled={action.pending}
								hierarchy="secondary"
								onClick={() => void write(null)}
							>
								{t("removeHeader")}
							</Button>
						) : null}
					</Stack>
					<ErrorLine text={action.error} />
				</>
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
				: t("fromVariables", header.variables.map((name) => `$${name}`).join(", "));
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
	const [draft, setDraft] = useState(() => JSON.stringify(entryOfView(config), null, 2));
	// The revision the draft was opened at: a save over a change made meanwhile is refused, never applied over it.
	const [opened] = useState(config.revision);
	const checked = useMemo(() => checkedEntry(draft), [draft]);
	return (
		<Stack gap="small">
			<Field.Root className={styles.json}>
				<Field.Label>{t("editAsJsonHint")}</Field.Label>
				<TextArea
					data-providers-json=""
					onValueChange={(value: string) => setDraft(value)}
					rows={14}
					spellCheck={false}
					value={draft}
				/>
			</Field.Root>
			{checked.kind === "ok" ? null : (
				<Text className={styles.error} data-providers-json-problem="">
					{checked.kind === "not-json" ? t("notJson", checked.text) : text(checked.message)}
				</Text>
			)}
			<div>
				<Button
					data-providers-json-save=""
					disabled={checked.kind !== "ok" || action.pending}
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
			</div>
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
