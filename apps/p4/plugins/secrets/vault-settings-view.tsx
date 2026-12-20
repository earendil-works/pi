// Settings → Things → Vault. The inventory shows metadata only; the outcome of a vault change lives in its own sheet.

import {
	Button,
	CopyButton,
	EmptyState,
	IconButton,
	InlineCode,
	Notice,
	Separator,
	Stack,
	Table,
	Text,
} from "@earendil-works/elanor-react";
import { compareNames, type KindName, type ThingId, withAbortSignal } from "@earendil-works/p4/v1";
import { ModelProviderV5 } from "@earendil-works/p4/v1/providers";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	ActionRow,
	ChevronRightIcon,
	ConfirmSheet,
	ErrorLine,
	type Held,
	PageConnection,
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useKindGrouping,
	useLinks,
	useMe,
	useMessages,
	useNames,
	useRegistry,
	useSheet,
	useTargetNames,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useEffect, useRef, useState } from "react";
import { FileVaultKind } from "./contract.ts";
import { MacKeychainKind } from "./keychain-kind.ts";
import { messages } from "./messages.ts";
import styles from "./vault-settings.module.css";
import {
	type VaultAction,
	type VaultChange,
	type VaultPosition,
	VaultSettings,
	type VaultSettingsKind,
} from "./vault-settings.ts";

const READ = ["backends", "status"] as const;
const SETTINGS = { kind: "settings" } as const;
const COMPLETION = "vault-change-complete";

/** The owner's Vault controls and inventory on the Thing's standard Settings page. */
export function VaultSettingsPart({ readOnly }: ThingSettingsProps<typeof VaultSettingsKind>) {
	const me = useMe();
	return me?.kind === "person" && me.owner ? <VaultContents readOnly={readOnly} /> : null;
}

function VaultContents({ readOnly }: { readonly readOnly: boolean }) {
	const { t } = useMessages(messages);
	const hold = useHeld(VaultSettings, {}, READ);
	switch (hold.kind) {
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "unavailable":
			return <Text>{t("vaultUnavailable")}</Text>;
		case "loading":
			return <Text role="status">{t("vaultLoading")}</Text>;
		case "ready":
			return (
				<Stack align="stretch" data-vault-settings="" gap="medium">
					<CurrentVault held={hold.held} readOnly={readOnly} />
					<Separator />
					<SecretInventory held={hold.held} />
				</Stack>
			);
	}
}

function SecretInventory({ held }: { readonly held: SettingsHold }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const names = useNames();
	const grouping = useKindGrouping();
	const [inventory, setInventory] = useState<readonly ThingId[] | "failed">();
	const { things, loading } = useTargetNames({ things: inventory === "failed" ? undefined : inventory });
	const { inventory: read } = held.plain;
	const { overlap } = useAction(held);
	useEffect(() => {
		const abort = new AbortController();
		void overlap((ctx) => read({}, withAbortSignal(abort.signal, ctx))).then((result) => {
			if (!abort.signal.aborted) setInventory(result.kind === "done" ? result.value : "failed");
		});
		return () => abort.abort();
	}, [read, overlap]);
	if (inventory === undefined || loading) return <Text role="status">{t("inventoryLoading")}</Text>;
	if (inventory === "failed") return <ErrorLine text={t("inventoryFailed")} />;
	if (things.size === 0)
		return (
			<EmptyState.Root data-secrets-empty="">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{t("noSecrets")}</EmptyState.Title>
						<EmptyState.Description>{t("noSecretsDetail")}</EmptyState.Description>
					</EmptyState.Copy>
				</EmptyState.Body>
			</EmptyState.Root>
		);

	return (
		<Table.Container>
			<Table.Root aria-label={t("inventory")} className={styles.inventory} data-secrets-inventory="">
				<Table.Head>
					<Table.Row>
						<Table.HeaderCell scope="col">{t("thing")}</Table.HeaderCell>
						<Table.HeaderCell scope="col">{t("kind")}</Table.HeaderCell>
						<Table.HeaderCell align="end" aria-label={t("settings")} scope="col" />
					</Table.Row>
				</Table.Head>
				<Table.Body>
					{[...things.values()].sort(compareNames).map(({ thing, workspace, kind, name }) => {
						const title = names.thing(kind, name);
						const group = grouping?.groupOf(kind);
						const kindLabel = group?.key === ModelProviderV5.name ? group.title : names.kind(kind);
						return (
							<Table.Row key={thing}>
								<Table.HeaderCell scope="row">{title}</Table.HeaderCell>
								<Table.Cell className={styles.kind}>
									{kind === RadiusAccount.name ? t("account") : kindLabel}
								</Table.Cell>
								<Table.Cell align="end" measure="nowrap">
									<IconButton
										aria-label={t("openThingSettings", title)}
										onClick={() => links.open({ kind: "thing", workspace, thing }, SETTINGS)}
									>
										<ChevronRightIcon />
									</IconButton>
								</Table.Cell>
							</Table.Row>
						);
					})}
				</Table.Body>
			</Table.Root>
		</Table.Container>
	);
}

type SettingsHold = Held<typeof VaultSettings, typeof READ>;

const MIGRATION_STATUS = {
	working: "migrationWorking",
	preparing: "migrationPreparing",
	transferring: "migrationTransferring",
} as const;

type VaultConfirmation = {
	readonly at: VaultPosition;
	readonly primaryKind: KindName;
	readonly destination: KindName;
};

function CurrentVault({ held, readOnly }: { readonly held: SettingsHold; readonly readOnly: boolean }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const connection = useRegistry(PageConnection);
	const action = useAction(held);
	const [confirmation, setConfirmation] = useState<VaultConfirmation>();
	const confirmed = useRef<VaultChange | null>(null);
	const [complete, setComplete] = useState<VaultChange>();
	const { backends, status } = held.data;
	if (status === null) return <ErrorLine text={t("vaultUnavailable")} />;

	const { at, primaryKind } = status;
	const labelOf = (kind: KindName) => {
		if (kind === FileVaultKind.name) return t("fileVault");
		if (kind === MacKeychainKind.name) return t("macKeychainVault");
		return backends.find((backend) => backend.kind === kind)?.label ?? kind;
	};
	const items = backends
		// The dropdown needs the current label even when that backend can't create another vault.
		.filter(({ selectable, kind }) => selectable || kind === primaryKind)
		.map(({ kind }) => ({ value: kind, label: labelOf(kind) }))
		.sort((a, b) => a.label.localeCompare(b.label));
	const phase = action.pending ? "working" : at.kind;
	const available = backends.some(({ kind }) => kind === primaryKind);
	const online = connection === undefined || connection === "connected";
	const canChange = online && available;
	const editable = !readOnly && phase === "idle" && canChange;
	const current = t("currentVault");
	const activeVault = (
		<RowList>
			{editable && items.some(({ value }) => value !== primaryKind) ? (
				<PickRow
					data={{ "data-secrets-current-vault": "" }}
					presentation="dropdown"
					label={current}
					onPick={(destination) => setConfirmation({ at, primaryKind, destination })}
					options={items}
					value={primaryKind}
				/>
			) : (
				<ValueRow data={{ "data-secrets-current-vault": "" }} label={current} value={labelOf(primaryKind)} />
			)}
			{/* A dropdown leaves the current value alone. Rotation is a separate, confirmed action. */}
			{editable && backends.some(({ kind, selectable }) => kind === primaryKind && selectable) ? (
				<ActionRow
					data={{ "data-secrets-rotate": "" }}
					label={t("rotate")}
					onChoose={() => setConfirmation({ at, primaryKind, destination: primaryKind })}
				/>
			) : null}
		</RowList>
	);
	if (readOnly) return activeVault;
	const rotating = confirmation !== undefined && confirmation.primaryKind === confirmation.destination;
	const toKeychain = confirmation?.destination === MacKeychainKind.name;
	const showCompletion = (result: VaultChange) => {
		setComplete(result);
		sheet.open(COMPLETION, { ended: () => setComplete(undefined) });
	};
	const change = async (request: VaultAction) => {
		const result = await action.run((ctx) => held.plain.change({ at, action: request }, ctx));
		if (result.kind === "done" && result.value !== null) showCompletion(result.value);
	};
	return (
		<>
			<Stack align="stretch" gap="xSmall">
				{activeVault}
				{available ? null : (
					<ErrorLine
						text={t(primaryKind === MacKeychainKind.name ? "macKeychainUnavailable" : "vaultUnavailable")}
					/>
				)}
				{phase === "idle" ? null : <Text role="status">{t(MIGRATION_STATUS[phase])}</Text>}
				{phase === "preparing" || phase === "transferring" ? (
					<RowList>
						<ActionRow
							disabled={!canChange}
							label={t("resumeMigration")}
							onChoose={() => void change({ kind: "resume" })}
						/>
						{phase === "preparing" ? (
							<ActionRow
								disabled={!online}
								label={t("cancelMigration")}
								onChoose={() => void change({ kind: "cancel" })}
							/>
						) : null}
					</RowList>
				) : null}
				{phase !== "idle" && available && primaryKind === MacKeychainKind.name ? (
					<RowNote>{t("macKeychainPrompt")}</RowNote>
				) : null}
				<ErrorLine text={action.error} />
				<RowNote>{t("vaultPluginHelp")}</RowNote>
			</Stack>
			{confirmation === undefined ? null : (
				<ConfirmSheet
					act={t(rotating ? "rotate" : "migrate")}
					danger={false}
					data={{ "data-secrets-confirm-vault": "" }}
					onClose={() => {
						setConfirmation(undefined);
						const result = confirmed.current;
						confirmed.current = null;
						if (result !== null) showCompletion(result);
					}}
					onConfirm={async (ctx) => {
						const { at, destination } = confirmation;
						const result = await held.plain.change({ at, action: { kind: "start", destination } }, ctx);
						if (!ctx.abortSignal?.aborted) confirmed.current = result;
					}}
					text={`${t("vaultChangeNotice", labelOf(confirmation.destination))} ${t(toKeychain ? "macKeychainBackup" : "vaultBackupNotice")}`}
					title={t(rotating ? "rotateQuestion" : "migrateQuestion")}
				/>
			)}
			{complete === undefined || !sheet.isOpen(COMPLETION) ? null : (
				<SheetFrame onClose={sheet.close} title={t(complete.rotated ? "keyRotated" : "migrationComplete")}>
					<VaultCompletion
						label={labelOf(complete.destination)}
						recoveryKey={complete.recoveryKey}
						close={sheet.close}
					/>
				</SheetFrame>
			)}
		</>
	);
}

function VaultCompletion({
	label,
	recoveryKey,
	close,
}: {
	readonly label: string;
	readonly recoveryKey: string | null;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const [revealed, reveal] = useState(false);
	return (
		<Stack align="stretch" gap="medium">
			<Text>{t("newVaultKey", label)}</Text>
			{recoveryKey === null ? null : (
				<>
					<Notice.Root data-secrets-new-key="" defaultOpen live={false} semantic="negative">
						<Notice.Icon />
						<Notice.Title>{t("saveNewKey")}</Notice.Title>
						<Notice.Detail>
							<Text>{t("newKeyWarning")}</Text>
							{revealed ? (
								<Stack align="center" direction="row" gap="small">
									<InlineCode className={styles.key} data-secrets-new-key-value="">
										{recoveryKey}
									</InlineCode>
									<CopyButton
										aria-label={t("recoveryKeyCopy")}
										copiedLabel={t("recoveryKeyCopied")}
										value={recoveryKey}
									/>
								</Stack>
							) : (
								<Button hierarchy="secondary" semantic="negative" onClick={() => reveal(true)}>
									{t("revealNewKey")}
								</Button>
							)}
						</Notice.Detail>
					</Notice.Root>
					<RowNote>{t("oldBackupKey")}</RowNote>
				</>
			)}
			<Stack align="end">
				<Button data-secrets-done="" onClick={close}>
					{t("done")}
				</Button>
			</Stack>
		</Stack>
	);
}
