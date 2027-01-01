// A thing's or a workspace's Share as rows, the one Share there is (target §18 `Share`): the Settings faces draw it
// (`thing-settings.tsx`, `workspace-settings.tsx`) and the `Share` token is it, in the sheet every other way in opens
// (a rail row's ⋯ Share…, `ManageDialog`, a session's people). People with access lists each party with a role
// (`usePeople`). Add access replaces that list inside its sheet, or opens a sheet from Settings; its picker also leads
// to an invite link for someone it doesn't find, and on a workspace to a new group. Share by link follows the list,
// always there for a Share holder: Create link opens the invite sheet, the open links (`LinkRows`) under it; then a
// workspace's Private. With `here` (who has the place open now), those first, marked "here now" (a dot on
// their initial) and the reader's
// own row named "(you)"; then by role, owners first, then by name (`hereFirst`, `shareOrder`). Each row has its kind's
// icon, its name, its role and where it is set at the end ("Owner · from Pi", "Editor"); pressing it opens the party's
// sheet: its name (a link to its page where that admits the reader; on the reader's own row their account instead),
// its role (the role dropdown for a Share holder, an owner's locked), where it is set, and why, its removal from here, and
// for an owner reading another person's row Make owner or Remove as owner (`OwnerAct`) and Remove from this Pi
// (`RemovePersonAct`). Past `FILTER_FROM` parties a filter by name above
// the list; the list scrolls in a box of its own.

import { Button, Heading, Stack } from "@earendil-works/elanor-react";
import {
	matchesWords,
	NO_THING,
	PartyInherited,
	type PersonId,
	RUNGS,
	type Rung,
	type ShareRow,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AddIcon,
	CheckRow,
	Invite,
	LinkIcon,
	locatedThing,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SearchField,
	useAction,
	useHeld,
	useLinks,
	useLocate,
	useMe,
	useMessages,
	useMessageText,
	useNames,
	usePeople,
	useRegistry,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { MeAddress, MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { useAllPeople, useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentType, createElement, memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { AddPeople, AddPeopleDialog } from "./add-people.tsx";
import { ErrorLine } from "./error-line.tsx";
import { useFromWords } from "./from-label.tsx";
import { HoldError } from "./hold-error.tsx";
import { LinkRows } from "./link-rows.tsx";
import { MakeGroup } from "./make-group.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { partyIcon, usePartyLabel, usePartyMark } from "./party-label.ts";
import { MachineOwnerLine, OwnerAct, RemovePersonAct, usePeopleActs } from "./person-manage.tsx";
import { PrivateSwitch } from "./private-switch.tsx";
import { labelsOf, type RoleChoice, roleParts, targetOf, write } from "./share.ts";
import { hereFirst, isHere, shareOrder } from "./share-order.ts";
import { SharePartsAt } from "./share-parts.ts";
import styles from "./share-rows.module.css";
import { type ShareTicks, usePluginRoles, useShareTicks } from "./share-ticks.ts";
import { WhyLine } from "./share-why.tsx";

/**
 * Thing `thing`'s Share at `workspace`, or the workspace's own without `thing`, as rows (see the file's head): a Share
 * holder can open an Add access step, then return to the same list. A memo part: a page drawing it renders it again
 * only when its props change.
 */
export const ShareRows = memo(function ShareRows({
	workspace,
	thing,
	here,
	headed = true,
	inSheet = false,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	/** Who has the place open now: their rows first and marked, the reader's named "(you)" (a session's people sheet). */
	readonly here?: ReadonlySet<PersonId>;
	/** Under the "Share" heading (a Settings face); a sheet titled Share draws none. */
	readonly headed?: boolean;
	readonly inSheet?: boolean;
}) {
	const { t } = useMessages(page);
	const people = usePeople(workspace, { thing });
	// The place (or the thing there) located: its path names where inherited roles come from, the same hold a Settings
	// face holds for its own path (no other read, no later wave).
	const located = useLocate(
		thing === undefined ? { kind: "workspace", workspace } : { kind: "thing", workspace, thing },
	);
	const placed = locatedThing(located);
	const share = useShareTicks(workspace, thing === undefined || placed?.shares === true);
	const kind = placed?.kind;
	const rows = people.kind === "ready" ? people.rows : undefined;
	const roles = usePluginRoles(
		share !== undefined || rows?.some((row) => row.extras.length > 0) === true ? { workspace, kind } : undefined,
		share,
	);
	// The plugin roles' labels, made once per change of the roles: every party's row takes the same array.
	const labels = useMemo(() => labelsOf(roles), [roles]);
	const sorted = useMemo(
		() => (rows === undefined ? undefined : [...rows].sort(here === undefined ? shareOrder : hereFirst(here))),
		[rows, here],
	);
	// Where the rows' roles come from, named from the path once, not a hold per row: a role set above is set on a place
	// of the path.
	const placeNames = useNames();
	const path = located.kind === "ready" ? located.path : undefined;
	const origins = useMemo(
		() => new Map(path?.map((step) => [step.workspace, placeNames.place(step.kind, step.name)]) ?? []),
		[path, placeNames],
	);
	const fromWords = useFromWords();
	const me = useMe();
	const reader = here !== undefined && me?.kind === "person" ? me.person : undefined;
	const label = usePartyLabel();
	const [query, setQuery] = useState("");
	const [open, setOpen] = useState<Opened | undefined>(undefined);
	const addButton = useRef<HTMLButtonElement>(null);
	const restoreAddFocus = useRef(false);
	const backToAccess = () => {
		restoreAddFocus.current = true;
		setOpen(undefined);
	};
	useEffect(() => {
		if (open !== undefined || !restoreAddFocus.current) return;
		restoreAddFocus.current = false;
		addButton.current?.focus();
	}, [open]);
	// The party whose sheet is open, by its key (its row read live from the list).
	const [party, setParty] = useState<string | undefined>(undefined);
	// Where a role row written here sits: the thing's home (what makes a session Private).
	const home = placed?.from ?? workspace;
	const shown = sorted?.find((row) => row.partyKey === party);
	const filtering = sorted !== undefined && sorted.length > FILTER_FROM;
	const found =
		filtering && query !== "" ? sorted.filter((row) => matchesWords(label(row.party, row.name), query)) : sorted;
	const adding =
		share !== undefined && open?.kind === "add"
			? {
					home,
					share,
					thing,
					workspace,
					onInvite: (note: string) => setOpen({ kind: "invite", note }),
					// A group is made at a workspace: a thing's Share offers none.
					onMakeGroup: thing === undefined ? (name: string) => setOpen({ kind: "group", name }) : undefined,
				}
			: undefined;
	if (adding !== undefined && inSheet) {
		return <AddPeople {...adding} inSheet onClose={backToAccess} />;
	}
	return (
		<Stack
			align="stretch"
			data-things-share-actions={share === undefined ? undefined : (thing ?? workspace)}
			gap="large"
		>
			{headed ? <RowHeading>{t("share")}</RowHeading> : null}
			<SharePartsAt slot="share" workspace={workspace} {...(thing === undefined ? {} : { thing })} />
			<Stack align="stretch" gap="small">
				<Stack align="center" direction="row" gap="auto" wrap="wrap">
					<Heading level={3} size={5}>
						{t("peopleWithAccess")}
					</Heading>
					{share === undefined ? null : (
						<Button
							data-things-add-people=""
							iconStart={<AddIcon />}
							onClick={() => setOpen(ADD)}
							ref={addButton}
						>
							{t("addPeople")}
						</Button>
					)}
				</Stack>
				{filtering ? (
					<SearchField
						autoFocus={false}
						data={{ "data-things-share-search": "" }}
						onChange={setQuery}
						placeholder={t("searchPeople")}
						value={query}
					/>
				) : null}
				{/* A Settings face waits for the parties' list to draw. The other sections draw while it loads. */}
				<div className={styles.list} data-things-awaits="" data-things-share-list="">
					{people.kind === "loading" ? null : (
						<RowList data={{ "data-things-share": thing ?? workspace }}>
							{found?.map((row) => (
								<PartyRow
									from={row.from === null ? undefined : fromWords(origins.get(row.from))}
									here={here !== undefined && isHere(row, here)}
									key={row.partyKey}
									onOpen={setParty}
									reader={reader}
									roles={labels}
									row={row}
								/>
							))}
						</RowList>
					)}
				</div>
				<ErrorLine text={people.kind === "failed" ? people.error : undefined} />
			</Stack>
			{share === undefined ? null : (
				<Stack align="stretch" data-things-share-links="" gap="small">
					<Stack align="center" direction="row" gap="auto" wrap="wrap">
						<Heading level={3} size={5}>
							{t("shareByLink")}
						</Heading>
						<Button
							data-things-invite-open=""
							hierarchy="secondary"
							iconStart={<LinkIcon />}
							onClick={() => setOpen(NEW_LINK)}
						>
							{t("createLink")}
						</Button>
					</Stack>
					<RowNote>{t("shareByLinkNote")}</RowNote>
					<LinkRows share={share} thing={thing} workspace={workspace} />
				</Stack>
			)}
			{share !== undefined && thing === undefined ? <PrivateSwitch share={share} workspace={workspace} /> : null}
			{adding === undefined ? null : <AddPeopleDialog {...adding} onClose={backToAccess} />}
			{share !== undefined && open?.kind === "group" ? (
				<MakeGroup name={open.name} onClose={() => setOpen(undefined)} workspace={workspace} />
			) : null}
			{share !== undefined && open?.kind === "invite" ? (
				<Invite note={open.note} onClose={() => setOpen(undefined)} thing={thing} workspace={workspace} />
			) : null}
			{shown === undefined ? null : (
				<PartySheet
					onClose={() => setParty(undefined)}
					onThing={thing !== undefined}
					origins={origins}
					roles={roles}
					row={shown}
					share={share}
					thing={thing}
					workspace={workspace}
				/>
			)}
		</Stack>
	);
});

/** What Share has open over its list: Add access, the invite sheet (its name to begin with), Make group (its name). */
type Opened =
	| { readonly kind: "add" }
	| { readonly kind: "invite"; readonly note: string }
	| { readonly kind: "group"; readonly name: string };

const ADD: Opened = { kind: "add" };

/** Create link's opening: a link with no name yet. */
const NEW_LINK: Opened = { kind: "invite", note: "" };

/** Past this many parties, a filter by name above their list. */
const FILTER_FROM = 8;

/**
 * One party's row: its icon (with the "here now" dot when `here`), its name ("(you)" after the reader's), its role and
 * where it is set; pressing it opens its sheet (`onOpen` with its key). A memo row: its props are stable while its row
 * and the roles stay.
 */
const PartyRow = memo(function PartyRow({
	row,
	roles,
	from,
	here,
	reader,
	onOpen,
}: {
	readonly row: ShareRow;
	readonly roles: ReturnType<typeof labelsOf>;
	/** Where its role comes from, in words (`undefined`: set here). */
	readonly from: string | undefined;
	readonly here: boolean;
	/** The reader, where Share names their row "(you)". */
	readonly reader: PersonId | undefined;
	readonly onOpen: (party: string) => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const name = label(row.party, row.name);
	const own = row.party.kind === "person" && row.party.person === reader;
	return (
		<ValueRow
			data={{
				"data-things-share-row": row.partyKey,
				...(here ? { "data-things-share-here": "" } : {}),
			}}
			Icon={useHereMark(usePartyMark(row.party, name), here ? t("hereNow") : undefined)}
			label={own ? t("partyYou", name) : name}
			onChoose={() => onOpen(row.partyKey)}
			value={<RoleLine from={from} roles={roles} row={row} />}
		/>
	);
});

/**
 * `Mark` with the "here now" dot on it when `here` names it (its words for assistive technology); one component per
 * mark and words, so the row's icon stays mounted.
 */
function useHereMark(Mark: ComponentType, here: string | undefined): ComponentType {
	return useMemo(
		() =>
			here === undefined
				? Mark
				: () =>
						createElement(
							"span",
							{ className: styles.mark },
							createElement(Mark),
							createElement("span", { "aria-label": here, className: styles.here, role: "img" }),
						),
		[Mark, here],
	);
}

/** A party's role in words, with where it is set when that is above (`from`): "Owner · from Pi", "Editor". */
function RoleLine({
	row,
	roles,
	from,
}: {
	readonly row: ShareRow;
	readonly roles: ReturnType<typeof labelsOf>;
	readonly from: string | undefined;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const role = row.owner ? t("owner") : t("roleList", roleParts(row, roles, t(RUNG_WORD[row.role]), text));
	const line = from === undefined ? role : `${role} · ${from}`;
	// Its elevation, in a word: the sheet says by whom, where and until when (`WhyLine`).
	return <>{row.elevation === null ? line : `${line} · ${t("elevatedShort")}`}</>;
}

/**
 * A party's sheet (the one rule for every row, groups mock 12-13): the head (its icon, its name, its role and where it
 * is set), Open its page (a person's or a group's, where it admits the reader; Your account on the reader's own row),
 * Role (a pick of the rungs, Use inherited where one comes from above; the plugin roles as check rows), why it has the
 * role, then the acts: for an owner reading another person's row Make owner or Remove as owner (`OwnerAct`), its
 * removal for a Share holder ("Remove from here" for a role set here, "Not here" for one from above: they stop coming in
 * here and keep it above; an owner's row has none, owners reach every place), and for that owner Remove from this Pi
 * last (`RemovePersonAct`).
 */
function PartySheet({
	row,
	roles,
	share,
	workspace,
	thing,
	onThing,
	origins,
	onClose,
}: {
	readonly row: ShareRow;
	readonly roles: ReturnType<typeof usePluginRoles>;
	readonly share: ShareTicks | undefined;
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	/** The Share of a thing (a role on the thing), not of a workspace. */
	readonly onThing: boolean;
	/** The places on Share's located path by id, named: here and where a role set above sits. */
	readonly origins: ReadonlyMap<WorkspaceId, string>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const label = usePartyLabel();
	const links = useLinks();
	const action = useAction(share);
	const fromWords = useFromWords();
	// The place above a role comes from, by name ("keeps Global"), and this place's.
	const aboveName = (row.from === null ? undefined : origins.get(row.from)) ?? "";
	const placeName = origins.get(workspace) ?? "";
	const name = label(row.party, row.name);
	const offered = row.party.kind === "agent" ? roles.agents : roles.people;
	const me = useMe();
	const own = me?.kind === "person" && row.party.kind === "person" && row.party.person === me.person;
	const modalHref = useModalRouteHref();
	const address = useRegistry(MeAddress);
	const target = row.opens ? targetOf(row.party, workspace) : undefined;
	// The reader's own row leads to their account, the one place they edit themself, not to their person page.
	const opens = own
		? address && { label: t("yourAccount"), href: modalHref(MeModalRoute, address.format(PROFILE)) }
		: target === undefined
			? undefined
			: { label: t("openPage", name), href: links.href(target) };
	const editable = share !== undefined && !row.owner;
	// Use inherited is offered only with the party's own row here (what `unsetRole` removes): its rung from above, the
	// World's (held while the sheet shows and offers it).
	const inheritedHold = useHeld(
		PartyInherited,
		editable && row.rowHere ? { workspace, thing: thing ?? NO_THING, party: row.partyKey } : undefined,
		INHERITED,
	);
	const inherit = inheritedHold.kind === "ready" ? inheritedHold.held.data.inherited : null;
	// A group granting Admin on this same target can also mask a lower personal grant here.
	const groupAdmin = inherit?.role === "admin" && inherit.from === (onThing ? null : workspace);
	const selected = row.rowHere && row.from === null && row.role === row.set && !groupAdmin ? row.role : CURRENT;
	// Use inherited, with the rung from above and where it is set (a row on the thing itself, a group's, is this
	// place's); without the place while its name loads.
	const inheritFrom = inherit === null ? undefined : inherit.from === null ? placeName : origins.get(inherit.from);
	const inheritOptions =
		inherit === null
			? []
			: [
					{
						value: INHERIT,
						label:
							inheritFrom === undefined
								? t("useInheritedAbove", t(RUNG_WORD[inherit.role]))
								: t("useInheritedFrom", t(RUNG_WORD[inherit.role]), inheritFrom),
					} as const,
				];
	// One write at a time (`run`: a second is busy): a plugin role's on or off is read from the row as last drawn, so a
	// second press sent before the first's answer would ask for the same again.
	const choose = (choice: RoleChoice) =>
		share === undefined ? undefined : action.run((ctx) => write(share, row, choice, thing, ctx));
	const labels = labelsOf(roles);
	const role = row.owner ? t("owner") : t("roleList", roleParts(row, labels, t(RUNG_WORD[row.role]), text));
	const line = row.from === null ? t("roleIn", role, placeName) : `${role} · ${fromWords(origins.get(row.from))}`;
	// An elevation deciding its role: a removal would change nothing while it stands (Take back is the act there), and a
	// plugin role needs a role under it (target §11, "Elevations").
	const elevated = row.elevation?.decides === true;
	const removal = !editable || elevated ? undefined : row.from === null ? "remove" : "notHere";
	// An owner reading another person's row (on their own nothing is offered, so nothing is held).
	const owning =
		me?.kind === "person" && me.owner && row.party.kind === "person" && !own ? row.party.person : undefined;
	const removeHere =
		removal === undefined ? null : (
			<ActionRow
				danger
				data={{ "data-things-party-remove": row.partyKey }}
				disabled={action.pending}
				label={removal === "remove" ? t(onThing ? "removeFromThing" : "remove") : t("notHere")}
				onChoose={() => choose({ kind: "remove" })}
			/>
		);
	// An elevation here, taken back by a Share holder here: only it goes (target §11, "Elevations").
	const takeBack =
		share === undefined || onThing || row.elevation?.from !== null ? null : (
			<ActionRow
				data={{ "data-things-party-take-back": row.partyKey }}
				disabled={action.pending}
				label={t("takeBackElevation")}
				onChoose={() => action.run((ctx) => share.takeBack({ party: row.party }, ctx))}
			/>
		);
	return (
		<RowSheet
			data={{ "data-things-party-sheet": row.partyKey }}
			Icon={partyIcon(row.party)}
			line={line}
			note={
				removal === "remove"
					? t(onThing ? "removeThingNote" : "removeNote", name)
					: removal === "notHere"
						? t("notHereNote", name, placeName, aboveName)
						: row.owner
							? t("ownerNote")
							: undefined
			}
			onClose={onClose}
			title={name}
		>
			{() => (
				<>
					<RowList>
						{opens === undefined ? null : (
							<ValueRow
								data={{ "data-things-party-open": row.partyKey }}
								label={opens.label}
								href={opens.href}
							/>
						)}
						{editable ? (
							<PickRow<Rung | typeof INHERIT | typeof CURRENT>
								data={{ "data-things-party-role": row.partyKey }}
								label={t("roleLabel")}
								onPick={(value) => {
									if (value !== CURRENT)
										choose(value === INHERIT ? { kind: "inherit" } : { kind: "rung", role: value });
								}}
								options={[
									...RUNGS.map((value) => ({ value, label: t(RUNG_WORD[value]) })),
									...(selected === CURRENT ? [{ value: CURRENT, label: line } as const] : []),
									...inheritOptions,
								]}
								pending={action.pending}
								presentation="dropdown"
								value={selected}
							/>
						) : (
							<ValueRow label={t("roleLabel")} value={role} />
						)}
						{editable && (!elevated || row.elevation?.under !== "none")
							? offered.map((extra) => (
									<CheckRow
										checked={row.extras.includes(extra.name)}
										data={{ "data-things-party-extra": extra.name }}
										disabled={action.pending}
										key={extra.name}
										label={text(extra.label)}
										onChange={() => choose({ kind: "extra", role: extra.name })}
									/>
								))
							: null}
					</RowList>
					{/* Use inherited's read: its words where it failed or was refused, while it is asked. */}
					<HoldError hold={inheritedHold} />
					<RowNote>
						<WhyLine onThing={onThing} origins={origins} roles={labels} row={row} />
					</RowNote>
					{takeBack === null ? null : <RowList>{takeBack}</RowList>}
					{owning !== undefined ? (
						<PersonPiActs person={owning} removeHere={removeHere} />
					) : removeHere === null ? null : (
						<RowList>{removeHere}</RowList>
					)}
					<ErrorLine text={action.error} />
				</>
			)}
		</RowSheet>
	);
}

/**
 * The acts on person `person` for an owner, from their row of All people (an owner's hold): Make owner or Remove as owner
 * (`OwnerAct`; the machine's owner's line instead on theirs), `removeHere` (the sheet's removal from this place, shown
 * also while All people loads), then Remove from this Pi (`RemovePersonAct`, nothing for an owner).
 */
function PersonPiActs({ person, removeHere }: { readonly person: PersonId; readonly removeHere: ReactNode }) {
	const listed = useAllPeople();
	const people = usePeopleActs();
	const row = listed.kind === "ready" ? listed.rows.find((each) => each.person === person) : undefined;
	const pi = row === undefined || people === undefined ? undefined : { row, people };
	if (pi?.row.machineOwner === true) return <MachineOwnerLine person={person} />;
	if (pi === undefined) return removeHere === null ? null : <RowList>{removeHere}</RowList>;
	return (
		<RowList>
			<OwnerAct people={pi.people} row={pi.row} />
			{removeHere}
			<RemovePersonAct people={pi.people} row={pi.row} />
		</RowList>
	);
}

/** The profile section of the person's own modal route: where the reader's own row leads. */
const PROFILE = { kind: "profile" } as const;

/**
 * The dropdown ignores a pick of its selected value. A local Viewer can still be "Admin · from Global":
 * rowHere says there is a row, not that it decides. Select the effective role as CURRENT in that case
 * so picking "Admin" still grants it here. CURRENT itself never writes.
 */
const CURRENT = "current";

/** Use inherited's value among the role's picks (no rung is named so). */
const INHERIT = "inherit";

/** What a party sheet reads of `PartyInherited`. */
const INHERITED = ["inherited"] as const;
