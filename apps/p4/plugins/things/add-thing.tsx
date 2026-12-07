// `AddThing` (target §18): the add dialog, in a sheet (Back closes it first): what `makes` offers here (thing kinds and
// workspace kinds in one list, grouped by interface under its owner's heading, then by plugin under its title, a
// plugin with one entry a plain row; then the kind's make step when it has one, else a name). One search field,
// bounded by the query's wire bound, filtering the offers on the page. Done, the sheet closes and `onAdded` gets the new
// thing or workspace and which it is (the dialog it was opened from stays). The maker is Admin of what they made.
// (Linking is dropped: every thing lives in one place; "+ New" with Recommended replaces this dialog, ERNDL-1503.)

import { Button, Field, Heading, Input, Stack } from "@earendil-works/elanor-react";
import {
	type KindName,
	type MessageData,
	type PluginName,
	QUERY_MAX,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	DescriptionIcon,
	KindMake,
	type ListKind,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useRegistry,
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

/** What the dialog shows: the choices, or a kind chosen to make (its step's input once it handed it over). */
type Step = { readonly kind: "choose" } | { readonly kind: "make"; readonly offer: Offer; readonly input: unknown };

/** The add dialog of `workspace`, narrowed to `kind`. */
export function AddThing({
	workspace,
	kind,
	onAdded,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind?: ListKind;
	readonly onAdded: (added: Added) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	// What was added, once the sheet closed: the dialog ends with `onAdded` then, else (Back, its close) `onClose`.
	const made = useRef<Added | undefined>(undefined);
	const { sheet, open } = useDialog(() => (made.current === undefined ? onClose() : onAdded(made.current)));
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const [query, setQuery] = useState("");
	const [step, setStep] = useState<Step>({ kind: "choose" });
	if (!open) return null;
	// It closes its sheet and leaves what follows to its caller's `onAdded`: a caller navigating there goes back over
	// the closed sheet, then pushes, when it was the only sheet open; over another (Manage's What is here) its close
	// moves nothing and the navigation replaces the open sheets' entry. No built-in caller navigates.
	const added = (what: Added) => {
		made.current = what;
		sheet.close();
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("addTo", info?.name ?? "")}>
			<div
				className={styles.fields}
				data-things-add-thing={workspace}
				// Set once the workspace's reference and its `makes` are in: what Make is offered from.
				data-things-held={info === undefined || makes === undefined ? undefined : ""}
			>
				{step.kind === "choose" ? (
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
						<MakeChoices
							kind={kind}
							onChoose={(offer) => setStep({ kind: "make", offer, input: undefined })}
							query={query}
							workspace={workspace}
						/>
					</>
				) : (
					<MakeStep
						offer={step.offer}
						onAdded={added}
						onBack={() => setStep({ kind: "choose" })}
						onInput={(input) => setStep({ ...step, input })}
						input={step.input}
						workspace={workspace}
					/>
				)}
			</div>
		</SheetFrame>
	);
}

/** The kinds `makes` offers here, grouped, filtered by `query`. */
function MakeChoices({
	workspace,
	kind,
	query,
	onChoose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly query: string;
	readonly onChoose: (offer: Offer) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const offers = useOffers(workspace, kind);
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

/** Making `offer`: its make step when it has one, then the name; Make. */
function MakeStep({
	workspace,
	offer,
	input,
	onInput,
	onAdded,
	onBack,
}: {
	readonly workspace: WorkspaceId;
	readonly offer: Offer;
	readonly input: unknown;
	readonly onInput: (input: unknown) => void;
	readonly onAdded: (added: Added) => void;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const make = held.kind === "ready" ? withTicks(held.ref, "make") : undefined;
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const hasStep = (things?.get(offer.kind)?.value.Make ?? workspaces?.get(offer.kind)?.value.Make) !== undefined;
	const [name, setName] = useState(offer.title);
	const action = useAction();
	if (hasStep && input === undefined) return <KindMake kind={offer.kind} onReady={onInput} workspace={workspace} />;
	return (
		<Stack data-things-make-step={offer.kind} gap="medium">
			<Field.Root>
				<Field.Label>{t("name")}</Field.Label>
				<Input data-things-make-name="" onValueChange={(value: string) => setName(value)} value={name} />
			</Field.Root>
			<ActionError text={action.error} />
			<Stack direction="row" gap="small">
				<Button
					data-things-make-go=""
					disabled={make === undefined || name.trim() === "" || action.pending}
					onClick={() =>
						action.run(async (ctx) => {
							if (make === undefined) return;
							const args = { kind: offer.kind, name: name.trim(), input: input ?? {} };
							if (offer.makes === "workspace")
								onAdded({ kind: "workspace", workspace: (await make.makeWorkspace(args, ctx)).workspace });
							else onAdded({ kind: "thing", thing: (await make.makeThing(args, ctx)).thing });
						})
					}
				>
					{t("make")}
				</Button>
				<Button hierarchy="secondary" onClick={onBack}>
					{t("cancel")}
				</Button>
			</Stack>
		</Stack>
	);
}
