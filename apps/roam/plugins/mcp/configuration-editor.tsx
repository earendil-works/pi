// The Configuration of an MCP server in its Settings, for a person who may edit it: one Save writes the alias, the
// transport (read only for a server kept from a file) and the secret of the person's own app, which is entered here and
// never shown again.

import { Button, Form, Stack } from "@earendil-works/elanor-react";
import type { KeptFrom } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	type Action,
	ErrorLine,
	InputRow,
	RowList,
	RowNote,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";
import type { McpServerKind, McpTransport, McpTransportInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { sameApp, sameTransport } from "./own.ts";
import { checkedTransport, draftOf, type TransportDraft } from "./transport-draft.ts";
import { ClientSecretRow, TransportFields, TransportRows } from "./transport-fields.tsx";

/** The server as Edit gives it. */
type Edit = Access<typeof McpServerKind.contract, "edit">;

/**
 * The own app's secret as edited, not saved yet: `typed` (`null`: the kept one goes), the transport saved as it was
 * first typed, the one it is `for`, and the one a Save of the person's sent with it (`sent`), which may have landed
 * though that Save failed.
 */
type SecretEdit = {
	readonly typed: string | null;
	readonly for: McpTransportInput;
	readonly sent?: McpTransportInput;
};

/**
 * The fields, their one save action the form `form`'s. `clientIdAbove`: the walkthrough has the client ID's field;
 * `edited`: the transport typed (`onEdit`), the caller's; `onSaved`: told the transport once a save wrote it;
 * `secretSet`: whether Pi keeps a secret for the app as saved; another address or client ID drops it.
 */
export function ConfigurationEditor({
	action,
	disabled,
	edit,
	transport,
	clientIdAbove,
	form,
	edited: editedTransport,
	onEdit: setEditedTransport,
	onSaved,
	secretSet,
	alias,
	kept,
}: {
	readonly action: Action;
	readonly disabled: boolean;
	readonly edit: Edit;
	readonly transport: McpTransport;
	readonly clientIdAbove: boolean;
	readonly form: string;
	readonly edited: TransportDraft | undefined;
	readonly onEdit: Dispatch<SetStateAction<TransportDraft | undefined>>;
	readonly onSaved: (transport: McpTransportInput) => void;
	readonly secretSet: boolean;
	readonly alias: string;
	readonly kept: KeptFrom | null;
}) {
	const { t } = useMessages(messages);
	const [editedAlias, setEditedAlias] = useState<string>();
	const [secretEdit, setSecretEdit] = useState<SecretEdit>();
	// Whether the last edit of the secret was dropped as overtaken (below): said until the next one, or a Save.
	const [dropped, setDropped] = useState(false);
	const [showError, setShowError] = useState(false);
	const saved = useMemo(() => draftOf(transport), [transport]);
	const draft = editedTransport ?? saved;
	const checked = useMemo(() => checkedTransport(draft), [draft]);
	const nextAlias = editedAlias?.trim();
	const aliasChanged = nextAlias !== undefined && nextAlias !== alias;
	const transportChanged =
		kept === null &&
		editedTransport !== undefined &&
		(checked.kind === "missing" || !sameTransport(checked.transport, transport));
	// What the fields say once saved: the secret is entered for its address and client ID alone.
	const next = transportChanged && checked.kind === "ready" ? checked.transport : transport;
	const secretKept = secretSet && sameApp(next, transport);
	// Someone else (or the file) gave the server another address or client ID since the secret was typed, and the person
	// typed no address of her own: hers was for the one before, so it goes for good, in the render that shows the new one.
	// A removal goes in any case: it is of the secret kept for the one before. Not while her own save is out.
	if (
		secretEdit !== undefined &&
		!action.pending &&
		!sameApp(secretEdit.for, transport) &&
		(secretEdit.sent === undefined || !sameApp(secretEdit.sent, transport)) &&
		(secretEdit.typed === null || !transportChanged || urlOf(next) === urlOf(secretEdit.for))
	) {
		setSecretEdit(undefined);
		setDropped(true);
	}
	const typed = secretEdit === undefined ? "" : secretEdit.typed;
	const secret = typed === null ? null : typed.trim();
	const own = next.kind === "http" ? next.oauth : undefined;
	const secretChanged = own !== undefined && (secret === null ? secretKept : secret !== "");
	const changed = aliasChanged || transportChanged || secretChanged;
	const invalid =
		transportChanged && checked.kind === "missing"
			? checked.key
			: secretChanged && secret !== null && /\s/.test(secret)
				? "badClientSecret"
				: undefined;
	const save = async () => {
		if (!changed || disabled || action.pending) return;
		setShowError(invalid !== undefined);
		if (invalid !== undefined) return;
		// A removal is of the secret kept for the app as saved: another app's save takes that one out itself.
		const removesOnlyHere = secret === null && !sameApp(next, transport);
		await action.run(async (ctx) => {
			// Changing the transport can reconnect the server. Write the alias first and clear each draft only on success.
			if (aliasChanged) {
				await edit.setAlias({ alias: nextAlias }, ctx);
				setEditedAlias((now) => (now === editedAlias ? undefined : now));
			}
			if (transportChanged && checked.kind === "ready") {
				if (!removesOnlyHere) setSecretEdit((now) => (now === undefined ? undefined : { ...now, sent: next }));
				await edit.setTransport({ transport: checked.transport }, ctx);
				setEditedTransport((now) => (now === editedTransport ? undefined : now));
				// The secret typed is for the address and client ID saved with it now.
				setSecretEdit((now) =>
					now === undefined || (now.typed === null && removesOnlyHere)
						? undefined
						: { typed: now.typed, for: next },
				);
				onSaved(checked.transport);
			}
			// After the transport: another address or client ID drops the secret kept before.
			if (secretChanged && next.kind === "http") {
				await edit.setClientSecret({ url: next.url, clientId: own.clientId, secret }, ctx);
			}
			// All of it saved: this edit of the secret is spent, whatever became of it.
			setSecretEdit((now) => (now?.typed === secretEdit?.typed ? undefined : now));
			setDropped(false);
		});
	};
	/** Takes `secret` (`null`: the kept one goes), for the server it was first typed for, else the one saved now. */
	const editSecret = (secret: string | null) => {
		setDropped(false);
		setSecretEdit((now) => (secret === "" ? undefined : { ...(now ?? { for: transport }), typed: secret }));
	};
	const secretRow = (
		<ClientSecretRow
			onChange={editSecret}
			placeholder={t(secretKept && secret !== null ? "clientSecretSet" : "clientSecretNotSet")}
			value={typed ?? ""}
			{...(secretKept && secret === "" ? { onRemove: () => editSecret(null) } : {})}
		/>
	);
	// A service's http:// address is said at once; what is missing yet, once Save is pressed.
	const said = invalid === "needsHttps" || showError ? invalid : undefined;
	return (
		<Form aria-label={t("configuration")} id={form} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="small">
				{kept === null ? (
					<TransportFields
						clientIdAbove={clientIdAbove}
						onChange={setEditedTransport}
						onOtherService={() => setSecretEdit(undefined)}
						secret={secretRow}
						value={draft}
					/>
				) : (
					// Read only, but for the secret: the Settings face's kept line says where it is set.
					<div data-mcp-kept={kept.layer}>
						<TransportRows secret={secretRow} transport={transport} />
					</div>
				)}
				<ErrorLine text={said === undefined ? undefined : t(said)} />
				<ErrorLine text={dropped ? t("clientChanged") : undefined} />
				<RowList>
					<InputRow
						data={{ "data-mcp-alias": "" }}
						label={t("alias")}
						onChange={setEditedAlias}
						placeholder={t("aliasPlaceholder")}
						value={editedAlias ?? alias}
					/>
				</RowList>
				<RowNote>{t("aliasLine")}</RowNote>
				<ErrorLine text={action.error} />
				<Stack align="end">
					<Button data-mcp-save disabled={!changed || disabled} pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}

/** The address `transport` reaches (`""`: a program). */
function urlOf(transport: McpTransportInput): string {
	return transport.kind === "http" ? transport.url : "";
}
