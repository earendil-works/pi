// Model providers visible to a session, in source order, with in-pane provider details.

import { Button, ButtonLink, Stack, Switch } from "@earendil-works/elanor-react";
import { idOf, type ManagedRow, type SessionId, type ThingId, ThingKindsView } from "@earendil-works/p4/v1";
import { ModelProviderV5, messages as providerMessages } from "@earendil-works/p4/v1/providers";
import {
	ActionRow,
	AddIcon,
	ErrorLine,
	locatedThing,
	NeurologyIcon,
	RowHeading,
	RowList,
	RowNote,
	ThingPart,
	useAction,
	useFilePolicy,
	useHeld,
	useKindIcon,
	useLinks,
	useLocate,
	useManagedThings,
	useMessages,
	useNames,
	useRegistry,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { ThingPages } from "@earendil-works/p4/v1/web/kit";
import {
	configurableProviderKind,
	ModelProviderPane,
	type ModelProviderSection,
	ProviderModelsList,
	useSessionModels,
} from "@earendil-works/p4/v1/web/providers";
import { LoadoutHeader } from "./loadout-header.tsx";
import styles from "./loadout-pane.module.css";
import { messages } from "./messages.ts";

const PROVIDERS = { kind: ModelProviderV5 } as const;
const MAKES = ["makes"] as const;
const KINDS = ["kinds"] as const;
const SETTINGS = { kind: "settings" } as const;

/** Opens the model providers screen and counts the accounts that supply models here. */
export function ModelProvidersSettingsRow({
	session,
	onOpen,
}: {
	readonly session: SessionId;
	readonly onOpen: () => void;
}) {
	const { t, locale } = useMessages(providerMessages);
	const offered = useSessionModels(session, "own");
	return (
		<ValueRow
			data={{ "data-loadout-providers": "" }}
			Icon={NeurologyIcon}
			label={t("modelProviders")}
			onChoose={onOpen}
			value={offered.kind === "ready" ? offered.rows.length.toLocaleString(locale) : undefined}
		/>
	);
}

/** Lists local and inherited providers, with switches that affect only this session. */
export function ModelProvidersSettingsScreen({
	session,
	backLabel,
	onBack,
	onProvider,
	onNew,
}: {
	readonly session: SessionId;
	readonly backLabel: string;
	readonly onBack: () => void;
	readonly onProvider: (thing: ThingId) => void;
	readonly onNew: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: providers } = useMessages(providerMessages);
	return (
		<>
			<LoadoutHeader
				Icon={NeurologyIcon}
				backLabel={backLabel}
				onBack={onBack}
				subtitle={t("settingsProvidersNote")}
				title={providers("modelProviders")}
			/>
			<ProviderRows onNew={onNew} onProvider={onProvider} session={session} />
		</>
	);
}

/** A provider's overview and its routed settings. Inherited providers can be edited only at their source. */
export function ModelProviderSettingsScreen({
	session,
	thing,
	backLabel,
	onBack,
	section,
	onSection,
}: {
	readonly session: SessionId;
	readonly thing: ThingId;
	readonly backLabel: string;
	readonly onBack: () => void;
	readonly section: ModelProviderSection | undefined;
	readonly onSection: (section: ModelProviderSection) => void;
}) {
	const { t } = useMessages(messages);
	const { t: providers } = useMessages(providerMessages);
	const names = useNames();
	const iconOf = useKindIcon();
	const links = useLinks();
	const pages = useRegistry(ThingPages);
	const located = useLocate({ kind: "thing", workspace: session, thing });
	const row = locatedThing(located);
	const provider = row?.implements === ModelProviderV5.name && row.available && row.letIn ? row : undefined;
	const owner =
		located.kind === "ready" ? located.path.find(({ workspace }) => workspace === provider?.from) : undefined;
	const ownerAt = owner?.present === true ? owner.workspace : undefined;
	const source = useLocate(ownerAt === undefined ? undefined : { kind: "thing", workspace: ownerAt, thing });
	const sourceRow = locatedThing(source);
	const ownerName = owner === undefined ? undefined : names.place(owner.kind, owner.name);
	const offered = useSessionModels(session, "own");
	const summary = offered.kind === "ready" ? offered.rows.find(({ provider }) => provider === thing) : undefined;
	const readAt = provider?.hidden === true ? (sourceRow?.letIn === true ? ownerAt : undefined) : session;
	const canRead = provider !== undefined && provider.blocked === null && readAt !== undefined;
	const part = provider === undefined ? undefined : pages?.get(provider.kind)?.value;
	const configurable = provider === undefined ? undefined : configurableProviderKind(provider.kind);
	const configurableThing =
		configurable === undefined || provider === undefined ? undefined : idOf(configurable, provider);
	const editableAtOwner =
		sourceRow?.letIn === true && sourceRow.blocked === null && sourceRow.ticks.includes("manage");
	const providerName = provider?.name ?? providers("modelProvider");
	const title =
		section === undefined
			? providerName
			: providers(section === "models" ? "models" : section === "account" ? "providerAccount" : "providerAdvanced");
	return (
		<>
			<LoadoutHeader
				Icon={provider === undefined ? NeurologyIcon : iconOf(provider.kind)}
				backLabel={section === undefined ? backLabel : providerName}
				onBack={onBack}
				status={
					canRead &&
					(section === "account" || (section === "advanced" && configurable === undefined)) &&
					part?.status !== undefined ? (
						<ThingPart part="Status" readOnly={provider.from !== null} thing={thing} workspace={readAt} />
					) : undefined
				}
				subtitle={
					provider?.from === null
						? t("loadoutFromHere")
						: ownerName === undefined
							? undefined
							: t("loadoutFrom", ownerName)
				}
				title={title}
			/>
			{provider?.hidden ? <RowNote>{t("hiddenHere")}</RowNote> : null}
			{located.kind === "failed" ? (
				<ErrorLine text={located.error} />
			) : provider?.hidden === true && source.kind === "failed" ? (
				<ErrorLine text={source.error} />
			) : located.kind === "loading" ||
				pages === undefined ||
				(provider?.hidden === true && ownerAt !== undefined && source.kind === "loading") ||
				(canRead && part?.settings === undefined && offered.kind === "loading") ? (
				<RowNote>{t("loading")}</RowNote>
			) : canRead && configurable !== undefined && configurableThing !== undefined ? (
				<ModelProviderPane
					key={section ?? "overview"}
					kept={provider.kept !== null}
					kind={configurable}
					readOnly={provider.from !== null}
					thing={configurableThing}
					workspace={readAt}
					{...(section === undefined ? ({ section: "overview", onSection } as const) : { section })}
				/>
			) : canRead && section === undefined && (summary !== undefined || part?.settings !== undefined) ? (
				<RowList data={{ "data-providers-overview": "" }}>
					{summary === undefined ? null : (
						<ValueRow
							data={{ "data-providers-section": "models" }}
							label={providers("models")}
							onChoose={() => onSection("models")}
							value={String(summary.models.length)}
						/>
					)}
					{part?.settings === undefined ? null : (
						<ValueRow
							data={{ "data-providers-section": "advanced" }}
							label={providers("providerAdvanced")}
							onChoose={() => onSection("advanced")}
						/>
					)}
				</RowList>
			) : canRead && section === "models" && summary !== undefined ? (
				<ProviderModelsList models={summary.models} providerName={summary.providerName} />
			) : canRead && section === "advanced" && part?.settings !== undefined ? (
				<ThingPart part="Settings" readOnly={provider.from !== null} thing={thing} workspace={readAt} />
			) : (
				<RowNote>{t("notAvailable")}</RowNote>
			)}
			{section === undefined && ownerAt !== undefined && ownerName !== undefined && editableAtOwner ? (
				<div>
					<ButtonLink
						data-loadout-provider-edit=""
						density="compact"
						hierarchy="tertiary"
						href={links.href({ kind: "thing", workspace: ownerAt, thing }, SETTINGS)}
					>
						{t("loadoutMcpEditSource", ownerName)}
					</ButtonLink>
				</div>
			) : null}
		</>
	);
}

/** The provider list, in source order with names sorted inside each source. */
function ProviderRows({
	session,
	onProvider,
	onNew,
}: {
	readonly session: SessionId;
	readonly onProvider: (thing: ThingId) => void;
	readonly onNew: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const names = useNames();
	const located = useLocate({ kind: "workspace", workspace: session });
	const offered = useSessionModels(session, "own");
	const listed = useManagedThings(session, PROVIDERS);
	const workspace = useWorkspace(session, MAKES);
	const kinds = useHeld(ThingKindsView, {}, KINDS);
	const hide = workspace.kind === "ready" ? workspace.held.can.hide : undefined;
	const action = useAction(hide);
	const canMake =
		workspace.kind === "ready" &&
		kinds.kind === "ready" &&
		workspace.held.data.makes.some((kind) => kinds.held.data.kinds[kind]?.implements === ModelProviderV5.name);
	if (listed.kind === "failed") return <ErrorLine text={listed.error} />;
	if (listed.kind === "loading") return <RowNote>{t("loading")}</RowNote>;
	if (listed.kind === "unavailable") return <RowNote>{t("notAvailable")}</RowNote>;
	const groups = Map.groupBy(
		listed.rows.toSorted((a, b) => a.level - b.level || a.name.localeCompare(b.name, locale)),
		(row) => row.from,
	);
	const counts = new Map<ThingId, number>(
		offered.kind === "ready" ? offered.rows.map(({ provider, models }) => [provider, models.length] as const) : [],
	);
	return (
		<Stack align="stretch" aria-busy={action.pending} data-loadout-providers-list="" gap="small">
			{groups.size === 0 ? <RowNote>{t("settingsProvidersNone")}</RowNote> : null}
			{Array.from(groups, ([from, rows]) => {
				const place =
					located.kind === "ready" ? located.path.find(({ workspace }) => workspace === from) : undefined;
				const label =
					from === null
						? t("loadoutFromHere")
						: place === undefined
							? t("loadoutInherited")
							: t("loadoutFrom", names.place(place.kind, place.name));
				return (
					<section aria-label={label} key={from ?? session}>
						<RowHeading>{label}</RowHeading>
						<RowList>
							{rows.map((row) => (
								<ProviderRow
									count={counts.get(row.thing)}
									disabled={action.pending}
									key={row.thing}
									onOpen={() => onProvider(row.thing)}
									onTurn={
										from === null || hide === undefined || row.blocked !== null
											? undefined
											: (shown) => void action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))
									}
									row={row}
								/>
							))}
						</RowList>
					</section>
				);
			})}
			<ErrorLine text={action.error} />
			{canMake ? (
				<RowList>
					<ActionRow
						data={{ "data-loadout-provider-new": "" }}
						Icon={AddIcon}
						label={t("settingsNewProvider")}
						onChoose={onNew}
					/>
				</RowList>
			) : null}
		</Stack>
	);
}

/** The provider's two independent controls for opening its detail and enabling it here. */
function ProviderRow({
	row,
	count,
	disabled,
	onOpen,
	onTurn,
}: {
	readonly row: ManagedRow;
	readonly count: number | undefined;
	readonly disabled: boolean;
	readonly onOpen: () => void;
	readonly onTurn: ((shown: boolean) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const policy = useFilePolicy(row.kind);
	const canOpen = row.letIn && row.available;
	const locked = policy === "loading" || (policy?.seed === row.thing && policy.lock !== null);
	const description = row.hidden
		? t("hiddenHere")
		: row.blocked !== null || !row.available
			? t("notAvailable")
			: count === undefined
				? undefined
				: t("settingsProviderModels", count);
	const attrs = { "data-loadout-provider": row.thing };
	if (onTurn === undefined || locked) {
		return (
			<ValueRow
				data={attrs}
				description={description}
				Icon={iconOf(row.kind)}
				label={row.name}
				onChoose={canOpen ? onOpen : undefined}
			/>
		);
	}
	return (
		<ValueRow
			control={
				<Switch.Root
					aria-label={t(row.hidden ? "loadoutMcpEnable" : "loadoutMcpDisable", row.name)}
					checked={!row.hidden}
					data-loadout-provider-switch={row.thing}
					disabled={disabled}
					onCheckedChange={onTurn}
				>
					<Switch.Thumb />
				</Switch.Root>
			}
			data={attrs}
			description={description}
			Icon={iconOf(row.kind)}
			label={
				canOpen ? (
					<Button
						className={styles.inlineName}
						data-loadout-provider-open=""
						density="compact"
						hierarchy="tertiary"
						onClick={onOpen}
					>
						{row.name}
					</Button>
				) : (
					row.name
				)
			}
		/>
	);
}
