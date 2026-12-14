// p4's page kit (`@earendil-works/p4/v1/web/kit`): what only the base's component implementations and the page host
// use, apart from the author's index (`/v1/web`). The things and chrome plugins implement the base's tokens and the
// page host with it (the registries of kinds' pages, faces and headings; the page host's parts; the view order; the
// pickers' and the owners' lists; the things plugin's own dialogs and moves), coding's Settings face reads the view
// order through it, and a third party replacing a token imports what that token's implementation needs. A plugin
// drawing its own pages never needs it. One instance per page, beside `/v1/web` (a host package of the web kind).
// Browser only.

import { defineRegistry } from "@earendil-works/chord";
import type { ComponentType } from "react";

export {
	type Added,
	FromLabel,
	type ListKind,
	type MakeElsewhereEntry,
	MovedNotice,
	type MoveOffer,
	type PageContent,
	PageCurrent,
	PageHolds,
	type PageShown,
	PersonName,
	PluginTitles,
	type Shown,
	targetKey,
	useDrawnPage,
	useHostedView,
	usePageStep,
	useViewChoices,
	type ViewChoice,
} from "../../things/contract.web.ts";
export { useDialog } from "../../things/dialog.ts";
export { InHostedView } from "../../things/hosted-view-scope.ts";
export type { KindGroup } from "../../things/kind-groups.ts";
export {
	useAgentsPicker,
	useAllGroups,
	useAllInviteLinks,
	useAllPeople,
	useInviteLinks,
	usePicker,
} from "../../things/lists-page.ts";
export { usePlaceAt } from "../../things/names.ts";
export { recommendedAt } from "../../things/recommended.ts";
export type { More, PickOption, RowData } from "../../things/row-tokens.ts";
export {
	EVERY_MANAGE,
	headingOf,
	InterfaceHeadings,
	isConfiguration,
	type ThingFaceShown,
	ThingPages,
	thingFaceOf,
	useThingFaces,
	type WorkspaceFaceShown,
	WorkspacePages,
	workspaceFaceOf,
} from "../../things/thing-page.ts";
export { KindMake } from "../../things/thing-part.ts";
export { type Move, type MoveRead, useMove } from "../../things/use-move.ts";
export { useOpensWith } from "../../things/use-opens-with.ts";
export { useOpenThing } from "../../things/use-view-order.ts";
export { useDrawingApp } from "../../things/view-host.ts";
export type { ComponentEntry, ComponentToken } from "./web/component-tokens.ts";
export { type Route, useRoute } from "./web/route.ts";

/**
 * The page's root: the one component the base renders inside the page's host (the chrome plugin's: the top bar, the
 * navigator and the route's view). The first by plugin name is used; a second is reported.
 */
export const PageRoot = defineRegistry<ComponentType, ComponentType | undefined>("pi.page-root", { version: 1 });
