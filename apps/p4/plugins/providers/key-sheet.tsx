// A configurable model provider's Key row in its Settings, for whoever holds Configure: where its key comes from (a
// sign-in, a variable of the login shell, a command, its models.json entry, none), never a value or a command's text.
// An owner opens its sheet (`ProviderKeys`, owners only): the key as a "$NAME" or "!command" key value and the
// provider's header values of that kind, as their own texts (`values`), each saved at the configuration's revision the
// owner saw (a change meanwhile is refused). A literal key is typed with Sign in, a literal header in Headers. Read only
// for a kept provider (its file's) and where the part is read only. Full height on a phone, Back closes it.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	InputRow,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import type { ConfigRevision, LoginSourceInfo, ProviderId } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProviderKeys } from "./own.ts";

/** The key's sheet. */
const KEY_SHEET = "key";

/** The Key row and, for an owner while the configuration is writable (`revision`), its sheet: see the file's head. */
export function KeyRow({
	provider,
	source,
	revision,
}: {
	readonly provider: ProviderId;
	readonly source: LoginSourceInfo;
	readonly revision: ConfigRevision | undefined;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const me = useMe();
	const owner = me?.kind === "person" && me.owner && revision !== undefined;
	const hold = useHeld(ProviderKeys, owner ? {} : undefined, NOTHING_READ);
	const keys = hold.kind === "ready" ? hold.held.plain : undefined;
	return (
		<>
			<ValueRow
				data={{
					"data-providers-key": source.kind,
					"data-providers-key-opens": keys === undefined ? undefined : "",
				}}
				label={t("key")}
				onChoose={keys === undefined ? undefined : () => sheet.open(KEY_SHEET)}
				value={<SourceText source={source} />}
			/>
			{sheet.isOpen(KEY_SHEET) && keys !== undefined && revision !== undefined ? (
				<SheetFrame onClose={sheet.close} title={t("key")}>
					<KeyValues keys={keys} provider={provider} revision={revision} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** `ProviderKeys` has no followed member: its methods only. */
const NOTHING_READ = [] as const;

/** Where the key comes from, in words (see the file's head). */
function SourceText({ source }: { readonly source: LoginSourceInfo }) {
	const { t } = useMessages(messages);
	switch (source.kind) {
		case "stored":
			return t("keyStored");
		case "none":
			return t("keyNone");
		case "config-value": {
			const how = source.command
				? t("fromCommand")
				: t("fromVariables", source.variables.map((name) => `$${name}`).join(", "));
			return source.where === "file" ? t("keyFromFile", how) : how;
		}
	}
}

/**
 * The owner's own key value and header values, read when the sheet opens at configuration revision `revision`, each
 * saved bound to the revision they were read at (then the one the sheet's own last save committed).
 */
function KeyValues({
	keys,
	provider,
	revision,
}: {
	readonly keys: KeysAccess;
	readonly provider: ProviderId;
	readonly revision: ConfigRevision;
}) {
	const { t } = useMessages(messages);
	const reading = useAction();
	const action = useAction();
	const [read, setRead] = useState<{ readonly key?: string; readonly headers: Record<string, string> } | undefined>();
	// The revision the values were read at, what every save binds to: a change made elsewhere meanwhile is refused (the
	// sheet says so), never saved over; the sheet's own save moves it to the revision that save committed.
	const [bound, setBound] = useState(revision);
	const [key, setKey] = useState<string | undefined>(undefined);
	const [name, setName] = useState("");
	const [value, setValue] = useState("");
	useEffect(() => {
		let current = true;
		void reading
			.overlap((ctx) => keys.values({ provider }, ctx))
			.then((answer) => {
				if (current && answer.kind === "done") setRead(answer.value);
			});
		return () => {
			current = false;
		};
	}, [keys, provider, reading.overlap]);
	if (read === undefined) return <ErrorLine text={reading.error} />;
	/** Runs change `call`, then reads the owner's values again. */
	const write = async (call: (context: Context) => Promise<{ readonly revision: ConfigRevision }>) => {
		const done = await action.run(call);
		if (done.kind !== "done") return false;
		setBound(done.value.revision);
		const again = await reading.overlap((ctx) => keys.values({ provider }, ctx));
		if (again.kind === "done") setRead(again.value);
		return true;
	};
	const keyDraft = key ?? read.key ?? "";
	return (
		<Stack data-providers-key-sheet="" gap="small">
			<RowNote>{t("keyValueHint")}</RowNote>
			<RowList>
				<InputRow
					data={{ "data-providers-key-value": "" }}
					label={t("keyValue")}
					onChange={setKey}
					placeholder="$ANTHROPIC_API_KEY"
					value={keyDraft}
				/>
			</RowList>
			<div>
				<Button
					data-providers-key-save=""
					disabled={action.pending || keyDraft.trim() === "" || keyDraft === read.key}
					onClick={async () => {
						if (await write((ctx) => keys.setKey({ provider, value: keyDraft.trim(), revision: bound }, ctx)))
							setKey(undefined);
					}}
				>
					{t("save")}
				</Button>
			</div>
			<Text>{t("headerValues")}</Text>
			<RowList>
				{Object.entries(read.headers).map(([header, text]) => (
					<ValueRow
						data={{ "data-providers-header-value-row": header }}
						key={header}
						label={header}
						onChoose={() => {
							setName(header);
							setValue(text);
						}}
						value={text}
					/>
				))}
				<InputRow
					data={{ "data-providers-header-value-name": "" }}
					label={t("headerName")}
					onChange={setName}
					value={name}
				/>
				<InputRow
					data={{ "data-providers-header-value-text": "" }}
					label={t("headerValue")}
					onChange={setValue}
					placeholder="!cat /run/secrets/token"
					value={value}
				/>
			</RowList>
			<Stack direction="row" gap="xSmall">
				<Button
					data-providers-header-value-save=""
					disabled={action.pending || name.trim() === "" || value.trim() === ""}
					onClick={async () => {
						const header = { provider, name: name.trim(), value: value.trim(), revision: bound };
						if (await write((ctx) => keys.setHeader(header, ctx))) {
							setName("");
							setValue("");
						}
					}}
				>
					{t("save")}
				</Button>
				{Object.hasOwn(read.headers, name.trim()) ? (
					<Button
						data-providers-header-value-remove=""
						disabled={action.pending}
						hierarchy="secondary"
						onClick={async () => {
							const header = { provider, name: name.trim(), value: null, revision: bound };
							if (await write((ctx) => keys.setHeader(header, ctx))) {
								setName("");
								setValue("");
							}
						}}
					>
						{t("removeHeader")}
					</Button>
				) : null}
			</Stack>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** `ProviderKeys` as an owner holds it: its methods. */
type KeysAccess = {
	readonly values: (
		args: { readonly provider: ProviderId },
		context: Context,
	) => Promise<{ readonly key?: string; readonly headers: Record<string, string> }>;
	readonly setKey: (
		args: { readonly provider: ProviderId; readonly value: string; readonly revision: ConfigRevision },
		context: Context,
	) => Promise<{ readonly revision: ConfigRevision }>;
	readonly setHeader: (
		args: {
			readonly provider: ProviderId;
			readonly name: string;
			readonly value: string | null;
			readonly revision: ConfigRevision;
		},
		context: Context,
	) => Promise<{ readonly revision: ConfigRevision }>;
};
