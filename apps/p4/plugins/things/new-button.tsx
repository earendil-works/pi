// `NewButton` (target §18): "+ New" at a place, offered while its `makes` offers the reader anything (a sheet open when
// it empties stays, with its draft; its Make waits for the make tick). The labelled button on a desktop (from 48rem of
// the viewport): a menu of what is recommended there (a pick opens the add sheet on that kind's make form) and More…
// (the sheet on its list); with nothing recommended, the sheet at once (no one-item menu). On a phone, and as the icon
// ("+"), the sheet at once (Recommended first), on a phone a full-screen drawer.
// Closed, it holds only the place and its `makes`: the offers (and with an override kind in `makes`, the place's things
// list) are held by the open menu and the sheet. The menu closes on Back and Forward (`usePopup`); the sheet is one
// history entry. `look` "button" (labelled New) or "icon" (a "+" for a row: the rail's levels); with `opens` what was
// made opens through the view host while the sheet is open. A kind another plugin starts elsewhere (`MakeElsewhere`:
// a session, the coding app's start screen) goes there when picked, from the menu or the sheet, no make form.

import { Button, IconButton, Menu } from "@earendil-works/elanor-react";
import type { KindName, WorkspaceId } from "@earendil-works/p4/v1";
import {
	AddIcon,
	AddThing,
	type ListKind,
	useMessages,
	useNarrowViewport,
	usePopup,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ComponentProps, useState } from "react";
import type { Offer } from "./add-offers.ts";
import { type AddStart, useRecommended } from "./add-thing.tsx";
import type { Added } from "./contract.web.ts";
import { MakeElsewhere, type MakeElsewhereEntry } from "./make-elsewhere.ts";
import { useKindIcon } from "./names.ts";
import { OffersHold, offerLabel } from "./offers-hold.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** What `NewButton` takes (its token's props). */
export type NewButtonProps = {
	readonly workspace: WorkspaceId;
	/** Narrows what it offers to a kind or an interface (What is here narrowed). */
	readonly kind?: ListKind;
	readonly look?: "button" | "icon";
	readonly opens?: boolean;
	readonly onAdded?: (added: Added) => void;
};

/** What the add sheet is open on: its list, or one kind's make form. */
type Adding = { readonly kind: "list" } | { readonly kind: "start"; readonly start: AddStart };

/** "+ New" at `workspace` (see the file's head). */
export function NewButton({ workspace, kind, look = "button", opens, onAdded }: NewButtonProps) {
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const makes = useWatch(ws?.makes);
	const [adding, setAdding] = useState<Adding | undefined>(undefined);
	const elsewhere = useRegistry(MakeElsewhere);
	// A kind started elsewhere opens there; any other pick opens the sheet.
	const add = (next: Adding) => {
		const entry = next.kind === "start" ? elsewhere?.get(next.start.kind) : undefined;
		if (entry === undefined) setAdding(next);
		else entry.open(workspace);
	};
	// `makes` gates the button only: an open sheet stays with its draft if it empties (Make waits for the make tick).
	return (
		<>
			{makes === undefined || makes.length === 0 ? null : (
				<Opener kind={kind} look={look} onAdd={add} workspace={workspace} />
			)}
			{adding === undefined ? null : (
				<AddThing
					instead={insteadOf(elsewhere)}
					kind={kind}
					onAdded={(added) => {
						setAdding(undefined);
						onAdded?.(added);
					}}
					onClose={() => setAdding(undefined)}
					opens={opens}
					start={adding.kind === "start" ? adding.start : undefined}
					workspace={workspace}
				/>
			)}
		</>
	);
}

/**
 * The button, or on a desktop with something recommended the menu: Recommended here, then More…. Closed, it holds only
 * what decides between the two (the place and its `makes`); the menu's items read the offers once it opens.
 */
function Opener({
	workspace,
	kind,
	look,
	onAdd,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly look: "button" | "icon";
	readonly onAdd: (adding: Adding) => void;
}) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const popup = usePopup();
	const recommended = useRecommended(workspace, kind);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	// The icon, and any look on a phone, open the sheet; the labelled button on a desktop its menu, when it has picks.
	const sheetAtOnce = look === "icon" || narrow;
	// Drawn once what it offers is known, so a click never opens the sheet where the menu was about to be.
	if (info === undefined || (!sheetAtOnce && recommended === undefined)) return null;
	const label = t("newIn", info.name);
	if (sheetAtOnce || recommended === undefined || recommended.length === 0)
		return (
			<TriggerLook
				label={label}
				look={look}
				narrow={narrow}
				onClick={() => onAdd({ kind: "list" })}
				workspace={workspace}
			/>
		);
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger render={<TriggerLook label={label} look={look} narrow={narrow} workspace={workspace} />} />
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup data-things-new-menu={workspace}>
						{/* The picks and More… behind one boundary: nothing moves under the pointer as the offers come in. */}
						<OffersHold kind={kind} workspace={workspace}>
							{(offers) =>
								offers === undefined ? null : (
									<>
										<Menu.Group>
											<Menu.GroupLabel>{t("recommendedHere")}</Menu.GroupLabel>
											<Picks kinds={recommended} offers={offers} onAdd={onAdd} />
										</Menu.Group>
										<Menu.Separator />
										<Menu.Item data-things-new-more="" onClick={() => onAdd({ kind: "list" })}>
											{t("moreKinds")}
										</Menu.Item>
									</>
								)
							}
						</OffersHold>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The menu's recommended kinds as items, each named as offered ("Override here" for an override kind applying here). */
function Picks({
	kinds,
	offers,
	onAdd,
}: {
	readonly kinds: readonly KindName[];
	readonly offers: readonly Offer[];
	readonly onAdd: (adding: Adding) => void;
}) {
	const { t } = useMessages(page);
	const icon = useKindIcon();
	return kinds.flatMap((kind) => {
		const offer = offers.find((each) => each.kind === kind);
		if (offer === undefined) return [];
		const Icon = icon(kind);
		// The sheet takes what it overrides from the offer (the one in effect above).
		return [
			<Menu.Item
				data-things-new-pick={kind}
				icon={<Icon />}
				key={kind}
				onClick={() => onAdd({ kind: "start", start: { kind } })}
			>
				{offerLabel(offer, t)}
			</Menu.Item>,
		];
	});
}

/** The button's look: "New" with a "+", or a "+" alone named "New in <place>"; a menu trigger's props passed on. */
function TriggerLook({
	look,
	label,
	narrow,
	workspace,
	...props
}: {
	readonly look: "button" | "icon";
	readonly label: string;
	/** A phone's: 48 px to hit. */
	readonly narrow: boolean;
	readonly workspace: WorkspaceId;
} & ComponentProps<"button">) {
	const { t } = useMessages(page);
	return look === "icon" ? (
		<IconButton
			{...props}
			aria-label={label}
			className={styles.hit}
			data-narrow={narrow ? "" : undefined}
			data-things-new={workspace}
			hierarchy="tertiary"
		>
			<AddIcon />
		</IconButton>
	) : (
		<Button
			{...props}
			className={styles.hit}
			data-narrow={narrow ? "" : undefined}
			data-things-new={workspace}
			hierarchy="secondary"
			iconStart={<AddIcon />}
		>
			{t("newThing")}
		</Button>
	);
}

/** The add sheet's `instead`: each kind started elsewhere, opened there. */
function insteadOf(
	elsewhere: ReadonlyMap<KindName, MakeElsewhereEntry> | undefined,
): ReadonlyMap<KindName, (workspace: WorkspaceId) => void> | undefined {
	return elsewhere === undefined ? undefined : new Map([...elsewhere].map(([kind, entry]) => [kind, entry.open]));
}
