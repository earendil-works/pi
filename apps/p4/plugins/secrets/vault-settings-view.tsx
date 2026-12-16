// Settings → Things → Vault. The inventory shows metadata only; the outcome of a vault change lives in its own sheet.

import {
	Button,
	Collapsible,
	CopyButton,
	EmptyState,
	InlineCode,
	Link,
	Notice,
	Stack,
	Table,
	Text,
} from "@earendil-works/elanor-react";
import { type KindName, type ThingId, withAbortSignal } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	ErrorLine,
	type Held,
	KeyIcon,
	PageConnection,
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useHeld,
	useLinks,
	useMe,
	useMessages,
	useRegistry,
	useSheet,
	useTargetNames,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useEffect, useId, useState } from "react";
import { FileVaultKind } from "./contract.ts";
import { MacKeychainKind } from "./keychain-kind.ts";
import { messages } from "./messages.ts";
import styles from "./vault-settings.module.css";
import { type VaultAction, type VaultChange, VaultSettings } from "./vault-settings.ts";

const READ = ["backends", "status"] as const;
const SETTINGS = { kind: "settings" } as const;
const SHEET = "vault";
const COMPLETION = "vault-change-complete";

/** Opens the owner's Vault sheet from Pi's Things section. */
export function VaultSettingsRow() {
	const { t } = useMessages(messages);
	const me = useMe();
	const sheet = useSheet();
	if (me?.kind !== "person" || !me.owner) return null;
	return (
		<>
			<ValueRow
				data={{ "data-vault-settings-open": "" }}
				Icon={KeyIcon}
				label={t("vault")}
				onChoose={() => sheet.open(SHEET)}
			/>
			{sheet.isOpen(SHEET) ? (
				<SheetFrame title={t("vault")} onClose={sheet.close}>
					<VaultContents />
				</SheetFrame>
			) : null}
		</>
	);
}

function VaultContents() {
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
					<SecretInventory held={hold.held} />
					<CurrentVault held={hold.held} />
				</Stack>
			);
	}
}

function SecretInventory({ held }: { readonly held: SettingsHold }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [inventory, setInventory] = useState<readonly ThingId[] | "failed">();
	const names = useTargetNames({ things: inventory === "failed" ? undefined : inventory });
	const { inventory: read } = held.plain;
	const { overlap } = useAction(held);
	useEffect(() => {
		const abort = new AbortController();
		void overlap((ctx) => read({}, withAbortSignal(abort.signal, ctx))).then((result) => {
			if (!abort.signal.aborted) setInventory(result.kind === "done" ? result.value : "failed");
		});
		return () => abort.abort();
	}, [read, overlap]);
	if (inventory === undefined || names.loading) return <Text role="status">{t("inventoryLoading")}</Text>;
	if (inventory === "failed") return <ErrorLine text={t("inventoryFailed")} />;
	if (names.things.size === 0)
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

	const groups = Map.groupBy(names.things.values(), ({ kind }) => kind.slice(0, kind.lastIndexOf(".")));
	const titles = new Map([
		["pi.providers", t("modelProviders")],
		["pi.mcp", t("mcpServers")],
		["pi.radius", t("radius")],
	]);
	const label = (plugin: string) => titles.get(plugin) ?? plugin;
	return (
		<Table.Container aria-label={t("inventory")}>
			<Table.Root aria-label={t("inventory")} data-secrets-inventory="">
				<Table.Head>
					<Table.Row>
						<Table.HeaderCell scope="col">{t("plugin")}</Table.HeaderCell>
						<Table.HeaderCell scope="col">{t("provider")}</Table.HeaderCell>
					</Table.Row>
				</Table.Head>
				<Table.Body>
					{[...groups]
						.sort(([a], [b]) => label(a).localeCompare(label(b)))
						.map(([plugin, rows]) => (
							<Table.Row key={plugin}>
								<Table.HeaderCell scope="row">{label(plugin)}</Table.HeaderCell>
								<Table.Cell>
									<Stack align="start" gap="xxSmall">
										{rows
											.sort((a, b) => a.name.localeCompare(b.name))
											.map(({ thing, workspace, name }) => (
												<Link key={thing} href={links.href({ kind: "thing", workspace, thing }, SETTINGS)}>
													{name}
												</Link>
											))}
									</Stack>
								</Table.Cell>
							</Table.Row>
						))}
				</Table.Body>
			</Table.Root>
		</Table.Container>
	);
}

type SettingsHold = Held<typeof VaultSettings, typeof READ>;

function CurrentVault({ held }: { readonly held: SettingsHold }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const connection = useRegistry(PageConnection);
	const notice = useId();
	const help = useId();
	const action = useAction(held);
	const [picked, setPicked] = useState<KindName | "">("");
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
		.filter(({ selectable }) => selectable)
		.map(({ kind }) => ({ value: kind, label: labelOf(kind) }))
		.sort((a, b) => a.label.localeCompare(b.label));
	const selected = items.find(({ value }) => value === picked);
	const available = backends.some(({ kind }) => kind === primaryKind);
	const offline = connection !== undefined && connection !== "connected";
	const change = async (request: VaultAction) => {
		const result = await action.run((ctx) => held.plain.change({ at, action: request }, ctx));
		if (result.kind !== "done") return;
		setPicked("");
		if (result.value === null) return;
		setComplete(result.value);
		sheet.open(COMPLETION, { ended: () => setComplete(undefined) });
	};
	return (
		<>
			<Collapsible.Root data-secrets-vault="">
				<Collapsible.Trigger
					data-secrets-vault-toggle=""
					render={<Button className={styles.vaultToggle} hierarchy="tertiary" iconEnd={<ChevronRightIcon />} />}
				>
					<span>{t("currentVault")}</span>
					<span className={styles.vaultValue} data-secrets-active="">
						{labelOf(primaryKind)}
					</span>
				</Collapsible.Trigger>
				<Collapsible.Panel render={<Stack align="stretch" gap="small" />}>
					<Notice.Root id={notice} live={false} semantic="information">
						<Notice.Icon />
						<Notice.Title>{t("vaultRotationNotice")}</Notice.Title>
					</Notice.Root>
					{available ? null : (
						<ErrorLine
							text={t(primaryKind === MacKeychainKind.name ? "macKeychainUnavailable" : "vaultUnavailable")}
						/>
					)}
					{available && (primaryKind === MacKeychainKind.name || selected?.value === MacKeychainKind.name) ? (
						<RowNote>{t("macKeychainPrompt")}</RowNote>
					) : null}
					{selected?.value === MacKeychainKind.name ? <RowNote>{t("macKeychainBackup")}</RowNote> : null}
					{action.pending ? (
						<Text role="status">{t("migrationWorking")}</Text>
					) : at.kind === "idle" ? (
						<Stack align="center" aria-describedby={help} direction="row" gap="xSmall" role="group">
							<div className={styles.picker}>
								<RowList>
									<PickRow
										data={{ "data-secrets-destination": "" }}
										label={t("vaultChoices")}
										onPick={offline || !available || items.length === 0 ? undefined : setPicked}
										options={items}
										value={selected?.value ?? ""}
									/>
								</RowList>
							</div>
							{selected === undefined ? null : (
								<Button
									aria-describedby={notice}
									data-secrets-migrate=""
									disabled={offline || !available}
									onClick={() => void change({ kind: "start", destination: selected.value })}
								>
									{t(selected.value === primaryKind ? "rotate" : "migrate")}
								</Button>
							)}
						</Stack>
					) : (
						<Stack gap="small">
							<Text>{t(at.kind === "preparing" ? "migrationPreparing" : "migrationTransferring")}</Text>
							<Stack direction="row" gap="small" wrap="wrap">
								<Button disabled={offline || !available} onClick={() => void change({ kind: "resume" })}>
									{t("resumeMigration")}
								</Button>
								{at.kind === "preparing" ? (
									<Button
										disabled={offline}
										hierarchy="secondary"
										onClick={() => void change({ kind: "cancel" })}
									>
										{t("cancelMigration")}
									</Button>
								) : null}
							</Stack>
						</Stack>
					)}
					<RowNote>
						<span id={help}>{t("vaultPluginHelp")}</span>
					</RowNote>
					<ErrorLine text={action.error} />
				</Collapsible.Panel>
			</Collapsible.Root>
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
		<Stack gap="medium">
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
				<Button onClick={close}>{t("done")}</Button>
			</Stack>
		</Stack>
	);
}
