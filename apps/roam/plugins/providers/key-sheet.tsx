// A configurable model provider's Key row in its Settings, for whoever holds Configure: where its key comes from (a
// sign-in, a variable of the login shell, a command, its models.json entry, none), never a value or a command's text.
// An owner opens its sheet (`ProviderKeys`, owners only): the key as a "$NAME" or "!command" key value and the
// provider's header values of that kind, as their own texts (`values`), each saved at the configuration's revision the
// owner saw (a change meanwhile is refused). A literal key is typed with Sign in, a literal header in Headers. Read only
// for a kept provider (its file's) and where the part is read only. Back closes the editor.

import { Button, Form, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	KeyIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useHeld,
	useMe,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { HeadersForm } from "./config-sheets.tsx";
import type { ConfigRevision, LoginSourceInfo, ProviderId } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProviderKeys } from "./own.ts";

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
	const [open, setOpen] = useState(false);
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
				onChoose={keys === undefined ? undefined : () => setOpen(true)}
				value={<SourceText source={source} />}
			/>
			{open && keys !== undefined && revision !== undefined ? (
				<RowSheet Icon={KeyIcon} line={null} onClose={() => setOpen(false)} title={t("key")}>
					{() => <KeyValues keys={keys} provider={provider} revision={revision} />}
				</RowSheet>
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
				: t(
						"fromVariables",
						source.variables.map((name) => `$${name}`),
					);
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
	const reload = async () => {
		const answer = await reading.run((ctx) => keys.values({ provider }, ctx));
		if (answer.kind === "done") setRead(answer.value);
	};
	const failure =
		reading.error === undefined ? null : (
			<Stack align="start" gap="small">
				{read === undefined ? null : <RowNote>{t("savedReadFailed")}</RowNote>}
				<ErrorLine text={reading.error} />
				<Button hierarchy="secondary" onClick={() => void reload()}>
					{t("retryRead")}
				</Button>
			</Stack>
		);
	if (read === undefined) return failure ?? <RowNote>{t("loading")}</RowNote>;
	// The write committed even if the next read fails. A retry only reads and never adopts another writer's revision.
	const write = async (call: (ctx: Context) => Promise<{ readonly revision: ConfigRevision }>, ctx: Context) => {
		const done = await call(ctx);
		setBound(done.revision);
		await reload();
	};
	const keyDraft = key ?? read.key ?? "";
	const typed = keyDraft.trim();
	const dirty = typed !== "" && typed !== read.key;
	const save = async () => {
		if (!dirty || action.pending) return;
		const done = await action.run((ctx) =>
			write((c) => keys.setKey({ provider, value: typed, revision: bound }, c), ctx),
		);
		if (done.kind === "done") setKey(undefined);
	};
	return (
		<Stack align="stretch" data-providers-key-sheet="" gap="small">
			{failure}
			{reading.pending ? <RowNote>{t("loading")}</RowNote> : null}
			{/* Preserve an unrelated draft without offering stale values for editing. */}
			<div hidden={reading.pending || failure !== null} inert={reading.pending || failure !== null}>
				<Stack align="stretch" gap="small">
					<RowNote>{t("keyValueHint")}</RowNote>
					<Form aria-label={t("keyValue")} onFormSubmit={() => void save()}>
						<Stack align="stretch" gap="small">
							<div inert={action.pending}>
								<RowList>
									<InputRow
										data={{ "data-providers-key-value": "" }}
										label={t("keyValue")}
										onChange={setKey}
										placeholder="$ANTHROPIC_API_KEY"
										value={keyDraft}
									/>
								</RowList>
							</div>
							<ErrorLine text={action.error} />
							<Stack align="end">
								<Button type="submit" data-providers-key-save disabled={!dirty} pending={action.pending}>
									{t("save")}
								</Button>
							</Stack>
						</Stack>
					</Form>
					<RowHeading>{t("headerValues")}</RowHeading>
					<HeadersForm
						headers={Object.entries(read.headers).map(([name, value]) => ({ name, value, kind: "plain" }))}
						edit={{
							kind: "reference",
							write: (name, value, ctx) =>
								write((c) => keys.setHeader({ provider, name, value, revision: bound }, c), ctx),
						}}
					/>
				</Stack>
			</div>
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
