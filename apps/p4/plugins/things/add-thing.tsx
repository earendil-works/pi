// `AddThing` (target §18): the add sheet (Back closes it first, whatever step it shows): what `makes` offers here
// (thing kinds and workspace kinds in one list, grouped by interface under its owner's heading, then by plugin under
// its title, a plugin with one entry a plain row), then the chosen kind's make step: its make form (`MakeProps`: the
// sheet's name field inside it, one Make) or, for a kind without one, the name and Make; its back control returns to
// the list ("All kinds"), or with `start` (opened on one kind's form, Override here passing the thing it overrides)
// closes the sheet. One search field, bounded by the query's wire bound, filtering the offers on the page. Done, with
// `opens` what was made opens through the view host while the sheet is open (the page takes the sheet's entry, so Back
// lands where the person was; a make answered after Back opens nothing), then `onAdded` gets it; without, the sheet
// closes and `onAdded` gets it. The maker is Admin of what they made.

import { Button, Field, Heading, Input, Stack } from "@earendil-works/elanor-react";
import {
	type KindName,
	type MessageData,
	type PluginName,
	QUERY_MAX,
	type StarterThing,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ArrowBackIcon,
	DescriptionIcon,
	KindMake,
	type ListKind,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useRegistry,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useRef, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { groupOffers, type Offer } from "./add-offers.ts";
import { NO_KIND } from "./contract.ts";
import type { Added } from "./contract.web.ts";
import { useDialog } from "./dialog.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { headingOf, InterfaceHeadings, PluginTitles, ThingPages, WorkspacePages } from "./thing-page.ts";

/** The add sheet of `workspace` (see the file's head). */
export function AddThing({
	workspace,
	kind,
	start,
	opens,
	onAdded,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind?: ListKind;
	readonly start?: { readonly kind: KindName; readonly overrides?: ThingId };
	readonly opens?: boolean;
	readonly onAdded: (added: Added) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	// What was made, once the sheet ended: the sheet ends with `onAdded` then, else (Back, its close) `onClose`.
	const made = useRef<Added | undefined>(undefined);
	// Whether the sheet is still open: a make answered after Back opens nothing.
	const live = useRef(true);
	const { sheet, open } = useDialog(() => {
		live.current = false;
		if (made.current === undefined) onClose();
		else onAdded(made.current);
	});
	const host = useViewHost();
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const offers = useOffers(workspace, kind);
	const [query, setQuery] = useState("");
	// The kind being made, kept as it was chosen: a `makes` that drops it meanwhile (another page made the one override
	// thing here first) leaves the form and the make's refusal in place.
	const [chosen, setChosen] = useState<Offer | undefined>(undefined);
	const offered = start === undefined ? undefined : offers.find((each) => each.kind === start.kind);
	// `start`'s kind is chosen once it is offered (the kinds view and `makes` come in a moment after the sheet).
	const [started, setStarted] = useState(false);
	if (!started && offered !== undefined) {
		setStarted(true);
		setChosen(offered);
	}
	if (!open) return null;
	// With `opens`, what was made opens while the sheet is open: the page's navigation takes the sheet's entry, so Back
	// from it lands where the person was, and the sheet's end hands it to `onAdded`. Without, the sheet closes first.
	const added = (what: Added) => {
		if (!live.current) return;
		made.current = what;
		if (opens !== true) return sheet.close();
		host.openTarget(
			what.kind === "workspace"
				? { kind: "workspace", workspace: what.workspace }
				: { kind: "thing", workspace, thing: what.thing },
		);
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("addTo", info?.name ?? "")}>
			<div
				className={styles.fields}
				data-things-add-thing={workspace}
				// Set once the workspace's reference and its `makes` are in: what Make is offered from.
				data-things-held={info === undefined || makes === undefined ? undefined : ""}
			>
				{chosen !== undefined ? (
					<MakeStep
						back={
							start === undefined
								? { label: t("allKinds"), go: () => setChosen(undefined) }
								: { label: t("cancel"), go: sheet.close }
						}
						key={chosen.kind}
						offer={chosen}
						onAdded={added}
						overrides={chosen.kind === start?.kind ? start.overrides : undefined}
						workspace={workspace}
					/>
				) : start !== undefined ? (
					// Not offered yet (`makes` and the kinds view come a moment after the sheet), or not to this reader here.
					<p className={styles.faded}>{makes?.includes(start.kind) === false ? t("notOffered") : null}</p>
				) : (
					<>
						<Field.Root>
							<Field.Label>{t("search")}</Field.Label>
							<Input
								data-things-add-query=""
								maxLength={QUERY_MAX}
								onValueChange={(value: string) => setQuery(value)}
								value={query}
							/>
						</Field.Root>
						<MakeChoices offers={offers} onChoose={setChosen} query={query} />
					</>
				)}
			</div>
		</SheetFrame>
	);
}

/** The kinds `makes` offers here, grouped, filtered by `query`. */
function MakeChoices({
	offers,
	query,
	onChoose,
}: {
	readonly offers: readonly Offer[];
	readonly query: string;
	readonly onChoose: (offer: Offer) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const titles = useRegistry(PluginTitles);
	const headings = useRegistry(InterfaceHeadings);
	const kindsView = useWatch(useHeld(ThingKindsView, {})?.interfaces);
	const icon = useKindIcon();
	const groups = groupOffers(offers, query);
	if (groups.length === 0) return <p className={styles.faded}>{t("nothingToAdd")}</p>;
	const row = (offer: Offer) => {
		const Icon = icon(offer.kind);
		return (
			<li className={styles.row} key={offer.kind}>
				<Button
					data-things-make={offer.kind}
					hierarchy="tertiary"
					iconStart={<Icon />}
					onClick={() => onChoose(offer)}
				>
					{offer.title}
				</Button>
			</li>
		);
	};
	const plugin = ({
		plugin: name,
		heading,
		offers: own,
	}: {
		plugin: PluginName;
		heading: boolean;
		offers: readonly Offer[];
	}) => {
		const title = titles?.get(name)?.title;
		return (
			<Stack data-things-plugin={name} gap="xSmall" key={name}>
				{heading && title !== undefined ? <Heading level={5}>{text(title)}</Heading> : null}
				<ul className={styles.rows}>{own.map(row)}</ul>
			</Stack>
		);
	};
	return (
		<Stack data-things-make-choices="" gap="small">
			{groups.map((group) => {
				if (group.kind === "plugin") return plugin(group.plugins);
				const heading =
					headings === undefined ? undefined : headingOf(headings, group.name, kindsView?.[group.name]?.plugin);
				return (
					<Stack data-things-interface={group.name} gap="xSmall" key={group.name}>
						<Heading level={4}>{heading === undefined ? group.name : text(heading.title)}</Heading>
						{group.plugins.map(plugin)}
					</Stack>
				);
			})}
		</Stack>
	);
}

/**
 * The kinds `makes` offers here (thing kinds and workspace kinds), narrowed to `wanted` (a kind, a workspace kind, or
 * the kinds implementing an interface), each with its plugin, interface and title as the page registered it.
 */
function useOffers(workspace: WorkspaceId, wanted: ListKind | undefined): readonly Offer[] {
	const held = useWorkspace(workspace);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	const view = useHeld(ThingKindsView, {});
	const kinds = useWatch(view?.kinds);
	const workspaceKinds = useWatch(view?.workspaceKinds);
	const titleOf = useKindTitle();
	return (makes ?? []).flatMap((name): Offer[] => {
		const kind = kinds?.[name];
		const workspaceKind = workspaceKinds?.[name];
		const face = kind?.implements ?? NO_KIND;
		if (wanted !== undefined && wanted.name !== name && wanted.name !== face) return [];
		if (kind !== undefined)
			return [{ makes: "thing", kind: name, plugin: kind.plugin, implements: face, title: titleOf(name) }];
		if (workspaceKind !== undefined)
			return [
				{ makes: "workspace", kind: name, plugin: workspaceKind.plugin, implements: NO_KIND, title: titleOf(name) },
			];
		// Not in the kinds view yet (it is a moment behind `makes`): offered once it is.
		return [];
	});
}

/** A kind's title (a thing kind's or a workspace kind's) in the reader's language; its name while none is registered. */
function useKindTitle(): (kind: KindName) => string {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const text = useMessageText();
	return (kind) => {
		const title: MessageData | undefined = things?.get(kind)?.value.title ?? workspaces?.get(kind)?.value.title;
		return title === undefined ? kind : text(title);
	};
}

/** A kind's icon (a thing kind's or a workspace kind's), a page's default while none is registered. */
function useKindIcon(): (kind: KindName) => ComponentType {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	return (kind) => things?.get(kind)?.value.Icon ?? workspaces?.get(kind)?.value.Icon ?? DescriptionIcon;
}

/**
 * Making `offer`: its back control, then its make form (the name field inside it, one Make) or, for a kind without
 * one, the name and Make; a refusal's text under it, the form keeping what was typed.
 */
function MakeStep({
	workspace,
	offer,
	overrides,
	back,
	onAdded,
}: {
	readonly workspace: WorkspaceId;
	readonly offer: Offer;
	readonly overrides: ThingId | undefined;
	readonly back: { readonly label: string; readonly go: () => void };
	readonly onAdded: (added: Added) => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const make = held.kind === "ready" ? withTicks(held.ref, "make") : undefined;
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const hasForm = (things?.get(offer.kind)?.value.Make ?? workspaces?.get(offer.kind)?.value.Make) !== undefined;
	const [name, setName] = useState(offer.title);
	const action = useAction();
	const blocked = make === undefined || name.trim() === "" || action.pending;
	const run = (input: unknown, starters: readonly StarterThing[] | undefined) =>
		action.run(async (ctx) => {
			if (make === undefined) return;
			const args = { kind: offer.kind, name: name.trim(), input };
			if (offer.makes === "workspace")
				onAdded({
					kind: "workspace",
					workspace: (
						await make.makeWorkspace(starters === undefined ? args : { ...args, things: [...starters] }, ctx)
					).workspace,
				});
			else onAdded({ kind: "thing", thing: (await make.makeThing(args, ctx)).thing });
		});
	const nameField = (
		<Field.Root>
			<Field.Label>{t("name")}</Field.Label>
			<Input data-things-make-name="" onValueChange={(value: string) => setName(value)} value={name} />
		</Field.Root>
	);
	return (
		<Stack data-things-make-step={offer.kind} gap="medium">
			<div>
				<Button data-things-make-back="" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={back.go}>
					{back.label}
				</Button>
			</div>
			{hasForm ? (
				<KindMake
					blocked={blocked}
					kind={offer.kind}
					name={nameField}
					onReady={run}
					overrides={overrides}
					submit={t("make")}
					workspace={workspace}
				/>
			) : (
				<>
					{nameField}
					<ActionError text={action.error} />
					<div>
						<Button data-things-make-go="" disabled={blocked} onClick={() => run({}, undefined)}>
							{t("make")}
						</Button>
					</div>
				</>
			)}
			{hasForm ? <ActionError text={action.error} /> : null}
		</Stack>
	);
}
