// The hooks probe's identity probes (`test/hook-identity.test.ts`): `identity` calls every page hook Pi Roam exports
// that answers something, each by its fixture (`FIXTURES`, by the hook's name) with inputs that stay the same (the
// session `s` where the address names it), and compares each answer at every commit with the last commit's
// (`Object.is`): a bump re-renders it with nothing else changed, so a hook answering a new object then is counted
// (`changed`), and a render the bumps didn't cause is counted apart (`foreign`: something did change). `loops` is the
// pattern a stable answer keeps from looping: a child memoizes a value on a hook's answer and an effect reflects it
// into its parent's state; a bump re-renders every parent once, and the test counts the reflections. `fresh` shows the
// other side: a role changed on the bell, a sheet opened and a thing made each give their hook's next answer, so a memo
// keyed on it reads the change; with page.md's grant recipe for raw references (`Grants`), a sheet's `ended` reading
// the sheets as they are then, and a preference written. Counts in `globalThis.identityCounts`. Test code: plain
// elements.

import {
	BACKGROUND_CONTEXT,
	type IdOf,
	type KindName,
	type LinkRow,
	NO_KIND,
	type PersonId,
	type PluginName,
	type RequestId,
	type SessionId,
	type ThingId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import {
	type Command,
	type Hold,
	PageConnection,
	PageView,
	plugin,
	useAction,
	useArchived,
	useCodeColors,
	useCollabText,
	useCommandKeys,
	useCommandTakes,
	useComponent,
	useErrorText,
	useFilePolicy,
	useHeld,
	useHeldEach,
	useHost,
	useHostedRoute,
	useKeyMatch,
	useKindGrouping,
	useKindIcon,
	useLinkHref,
	useLinks,
	useLocate,
	useLockedFields,
	useMakeIn,
	useManagedThings,
	useMe,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	useOverriddenStart,
	usePageSlot,
	usePageView,
	usePeople,
	usePerson,
	usePopup,
	usePreHold,
	usePublicHref,
	useRegistry,
	useRegistryHold,
	useRequest,
	useRolePlaces,
	useScreenId,
	useSelection,
	useSheet,
	useTargetNames,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useDeviceWay, useSharedPhoneBar, useTitleRow } from "@earendil-works/pi-roam/v1/web/chrome";
import { useDrawerSwipe, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { useCommandMenuInput, useCommandMenuQuery, useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useFileLink } from "@earendil-works/pi-roam/v1/web/files";
import {
	type PageShown,
	useAgentsPicker,
	useAllGroups,
	useAllInviteLinks,
	useAllPeople,
	useCommandScopeMark,
	useCommandsVersion,
	useDialog,
	useDrawingApp,
	useDrawnPage,
	useHostedView,
	useInviteLink,
	useInviteLinks,
	useKeyedCommandScopes,
	useMainCommandScope,
	useModalRouteHref,
	useModalRouteView,
	useMove,
	useMoveRead,
	useOpensWith,
	useOpenThing,
	useOverlayCommandScope,
	usePageStep,
	usePersonRoles,
	usePicker,
	usePlaceAt,
	usePluginInfo,
	usePluginWords,
	usePrivatePreview,
	useRoute,
	useThingFaces,
	useViewChoices,
	useViewOrder,
} from "@earendil-works/pi-roam/v1/web/kit";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
import { useSessionFileServerNames } from "@earendil-works/pi-roam/v1/web/mcp";
import { type ListGroup, type ListSource, useReportedList } from "@earendil-works/pi-roam/v1/web/mentions";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useModelNotice, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import {
	useConversationLocation,
	useFailureWords,
	useMainConversation,
	useNearestDefaults,
	usePaneConversations,
	usePlaceActs,
	useSessionAgent,
	useSessionPreset,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	useMarkRead,
	useModelChoice,
	useOpenConversation,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { BellKind, Flag, messages, Places } from "./contract.ts";
import { hooksProbePlugin } from "./plugin.ts";

/** What the identity probes count, for a test to read. */
/** The plugins `usePluginInfo`'s fixture shows: a list's names, one array for the page's life. */
const SHOWN_PLUGINS: readonly PluginName[] = ["pi.things" as PluginName, "pi.chrome" as PluginName];

const counts = {
	identity: {
		/** Whether commits are counted (`arm` starts a round afresh). */
		armed: false,
		/** Commits counted since `arm`. */
		renders: 0,
		/** Of those, the ones no bump caused. */
		foreign: 0,
		/** Commits whose answer was a new object, by hook. */
		changed: {} as Record<string, number>,
		/** Each answer's `kind` now, where it has one, else whether it is `defined` or `undefined`, by hook. */
		kinds: {} as Record<string, string>,
		/** The hooks with a fixture. */
		names: [] as string[],
	},
	loops: {
		/** Renders per parent. */
		renders: {} as Record<string, number>,
		/** Reflections per child: its effect setting the parent's state. */
		reflected: {} as Record<string, number>,
		/** The last bump each child's passive effects ran for. */
		flushed: {} as Record<string, number>,
	},
};

/** Starts a counted round of the identity probe. */
function arm(): void {
	counts.identity.armed = true;
	counts.identity.renders = 0;
	counts.identity.foreign = 0;
	counts.identity.changed = {};
}

Object.assign(globalThis, { identityCounts: counts, armIdentity: arm });

/** What a fixture gets: the probe's ids (from the address) and the values it keeps for the hooks' inputs. */
type Inputs = {
	readonly w: WorkspaceId;
	readonly t: ThingId;
	readonly session: SessionId;
	readonly request: RequestId | undefined;
	readonly target: { readonly kind: "workspace"; readonly workspace: WorkspaceId };
	readonly moved: {
		readonly moving: "thing";
		readonly from: WorkspaceId;
		readonly thing: ThingId;
		readonly kind: KindName;
		readonly name: string;
	};
	readonly held: readonly { readonly workspace: WorkspaceId }[];
};

/** A hook's answer with inputs that stay the same. */
type Fixture = (inputs: Inputs) => unknown;

const onMove = () => {};

const onPiece = () => {};

const onClose = () => {};

/** No element, for `useDrawerSwipe`'s `within` while it is off. */
const NO_ELEMENT = { current: null };

const NO_PIECE: readonly string[] = [];

/** A target's page with nothing to show, for `usePageStep` where the page shows neither an app nor a target. */
const NO_PAGE: Extract<PageShown, { readonly kind: "target" }> = {
	kind: "target",
	// A made-up id: the step is never called.
	target: { kind: "workspace", workspace: "none" as WorkspaceId },
	path: [],
	end: undefined,
	face: { kind: "none" },
	area: "main",
	content: { kind: "none" },
};

/** What `useOverriddenStart` picks from the thing's members it reads (none): the first values, `FIRST`. */
const pickFirst = () => FIRST;

const FIRST = 0;

/**
 * The code `useCodeColors` reads, in a language Shiki doesn't color, and its lines shown: colors arriving while the
 * bumps run are a change, not a new answer for nothing.
 */
const CODE = "export const a = 1;";
const SHOWN = { from: 0, to: 64 } as const;

/** A made-up invite link's id: the link's hold answers as for any link the reader may not see, the same each render. */
const NO_LINK = "none" as LinkRow["invite"];

/** A made-up person, for `usePersonRoles` before the reader is known. */
const NO_PERSON = "none" as PersonId;

/** What the workspace fixtures read. */
const INFO = ["info"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;

/** The probe's command, for the command hooks (`web.tsx` declares it). */
export const Ring: Command = {
	id: hooksProbePlugin.id("ring"),
	title: messages.message("tickPull"),
	keys: ["mod+shift+b"],
};

/** The keys of `useKeyedCommandScopes`' fixture. */
const PANES = ["left", "right"];

/** What `useReportedList`'s fixture asks: a query, one group of one source (never rendered: nothing reports), limits. */
const ASKED = { query: "" };
const GROUPS: readonly ListGroup<ListSource, string>[] = [
	{ key: "probe", title: "Probe", sources: [{ key: "probe", component: () => null }] },
];
const LIMITS = { group: 5, step: 10 };

/** A shared text's members, for `useCollabText` (no snapshot given: its answer is `none`, the one constant). */
const TEXT = plugin("roam-test-hooks-probe").text("text");

/** The probe's page slot, for `usePageSlot`. */
const SLOT = plugin("roam-test-hooks-probe").pageSlot("identity", { initial: 0 });

/** Each exported hook that answers something, by name, called with inputs that stay the same. */
const FIXTURES: Readonly<Record<string, Fixture>> = {
	useAction: () => useAction(),
	useAgentsPicker: ({ w }) => useAgentsPicker(w, { query: "" }),
	useAllGroups: () => useAllGroups(),
	useAllInviteLinks: () => useAllInviteLinks(),
	useAllPeople: () => useAllPeople(),
	useArchived: ({ w }) => useArchived(w),
	useCodeColors: () => useCodeColors(CODE, "txt", SHOWN),
	useCollabText: () => useCollabText(TEXT, undefined, undefined),
	useCommandKeys: () => useCommandKeys(Ring),
	useCommandMenuInput: () => useCommandMenuInput(),
	useCommandMenuQuery: () => useCommandMenuQuery(),
	useOpenCommandMenu: () => useOpenCommandMenu(),
	useCommandTakes: () => useCommandTakes(),
	useComponent: () => useComponent(PageView),
	useConversationLocation: ({ session }) => useConversationLocation(session, undefined),
	useDialog: () => useDialog(onClose),
	useDrawerSwipe: () =>
		useDrawerSwipe({ side: "end", within: NO_ELEMENT, enabled: false, open: false, onOpen: onClose }),
	useDrawingApp: () => useDrawingApp(),
	useDrawnPage: () => useDrawnPage(usePageView()),
	useErrorText: () => useErrorText(),
	// A failure made anew at each render, as its callers do: the answer is text, the same while its words are.
	useFailureWords: () => useFailureWords({ reason: "no_model" }),
	// Outside `FileLinks`: no link, the same answer.
	useFileLink: () => useFileLink("a.txt"),
	useFilePolicy: () => useFilePolicy(RadiusAccount.name),
	useHeld: ({ w }) => useHeld(Workspace, { workspace: w }, INFO),
	useHeldEach: ({ held }) => useHeldEach(Workspace, held, INFO),
	useHost: () => useHost(),
	useHostedRoute: () => useHostedRoute(undefined, NO_PIECE, onPiece),
	useHostedView: () => useHostedView(),
	useInviteLink: ({ w }) => useInviteLink(w, NO_LINK),
	useInviteLinks: ({ w }) => useInviteLinks(w),
	useKeyMatch: () => useKeyMatch(Ring),
	useKindGrouping: () => useKindGrouping(),
	useKindIcon: () => useKindIcon(),
	useLinkHref: () => useLinkHref(),
	useLinks: () => useLinks(),
	useLocate: ({ w, t }) => useLocate({ kind: "thing", workspace: w, thing: t }),
	useLockedFields: ({ t }) => {
		const row = useFilePolicy(RadiusAccount.name);
		// The seed, or an unrelated thing when the files set nothing.
		return useLockedFields(RadiusAccount.name, row === "loading" || row === null ? t : row.seed);
	},
	useMachines: ({ w }) => useMachines(w),
	useMainConversation: ({ session }) => useMainConversation(session),
	useMakeIn: () => useMakeIn(),
	useManagedThings: ({ w }) => useManagedThings(w),
	useMe: () => useMe(),
	useMessageText: () => useMessageText(),
	useMessages: () => useMessages(messages),
	useModelChoice: () => useModelChoice(null, undefined, undefined),
	useModelNotice: () => useModelNotice(undefined, undefined),
	useMove: ({ moved }) => useMove(moved),
	useMoveRead: ({ moved, w }) => useMoveRead(moved, w),
	useNames: () => useNames(),
	useDeviceWay: () => useDeviceWay(),
	useNarrowViewport: () => useNarrowViewport(),
	useSharedPhoneBar: () => useSharedPhoneBar(),
	useNearestDefaults: ({ w }) => useNearestDefaults(w),
	useMarkRead: ({ session }) => useMarkRead(session),
	useOpenConversation: () => useOpenConversation(),
	useOpenThing: () => useOpenThing(),
	useOpensWith: ({ w }) => useOpensWith(w),
	usePaneConversations: ({ session }) => usePaneConversations(session),
	usePlaceActs: ({ w }) => usePlaceActs(w),
	useOverlayCommandScope: () => useOverlayCommandScope(),
	useCommandScopeMark: () => useCommandScopeMark(),
	useCommandsVersion: () => useCommandsVersion(),
	useKeyedCommandScopes: () => useKeyedCommandScopes("pane", PANES),
	useMainCommandScope: () => useMainCommandScope(),
	useModalRouteHref: () => useModalRouteHref(),
	useModalRouteView: () => useModalRouteView(),
	useOverriddenStart: ({ w, t }) => useOverriddenStart(BellKind, w, t, NO_READ, pickFirst, FIRST),
	usePageSlot: () => usePageSlot(SLOT, "identity"),
	usePageStep: () => {
		const page = usePageView();
		return usePageStep(page.kind === "app" || page.kind === "target" ? page : NO_PAGE, true);
	},
	usePageView: () => usePageView(),
	// Outside a pane grid: `true`, the same answer.
	usePaneShown: () => usePaneShown(),
	usePeople: ({ w }) => usePeople(w),
	usePluginInfo: () => usePluginInfo(SHOWN_PLUGINS),
	usePluginWords: () => usePluginWords(),
	usePerson: () => {
		const me = useMe();
		return usePerson(me?.kind === "person" ? me.person : undefined, NO_READ);
	},
	usePersonRoles: () => {
		const me = useMe();
		// Before the reader is known, a made-up person's (the hold changes once, before the rounds count).
		return usePersonRoles(me?.kind === "person" ? me.person : NO_PERSON);
	},
	usePicker: ({ w }) => usePicker(w, { purpose: "people" }),
	usePlaceAt: () => usePlaceAt(),
	usePopup: () => usePopup(),
	usePreHold: () => usePreHold(),
	usePreference: () => usePreference(Flag),
	usePrivatePreview: ({ w }) => usePrivatePreview(w),
	// `undefined` until `PublicBase` answered, then the function while the origin stays.
	usePublicHref: () => usePublicHref(),
	useRegistry: () => useRegistry(PageConnection),
	useRegistryHold: () => useRegistryHold(PageConnection),
	useReportedList: () => useReportedList(ASKED, GROUPS, LIMITS),
	useRequest: ({ request }) => {
		const state = useRequest(request);
		// With a question, wait for that question's read. Compare the whole answer, also with nothing selected.
		return request === undefined || state.view?.request === request ? state : undefined;
	},
	useRolePlaces: ({ w }) => useRolePlaces(w, {}),
	useRoute: () => useRoute(),
	useScreenId: () => useScreenId(),
	useSessionAgent: ({ session }) => useSessionAgent(session, []),
	useSessionFileServerNames: ({ session, w }) => useSessionFileServerNames(session === w ? undefined : session),
	useSessionModels: ({ w }) => useSessionModels(w, "new"),
	useSessionPreset: ({ session }) => useSessionPreset(session, onMove),
	useSelection: ({ w }) => useSelection(Places, { workspace: w }),
	useSessionSide: () => useSessionSide(),
	// Outside a session's area: none, the same answer.
	useSessionTabs: () => useSessionTabs(),
	useSheet: () => useSheet(),
	// A new array of the same ids each render: the same answer.
	useTargetNames: ({ w, t }) => useTargetNames({ workspaces: [w], things: [t] }),
	useThing: ({ w, t }) => useThing(BellKind, w, t as IdOf<typeof BellKind>, NO_READ),
	useThingFaces: () => useThingFaces(),
	useThings: ({ w }) => useThings(w),
	// Outside an app sharing the row: `null`, the same answer.
	useTitleRow: () => useTitleRow(),
	useViewChoices: ({ target }) => useViewChoices(target, "page"),
	useViewOrder: ({ target }) => useViewOrder(target, { where: "page" }),
	useWatch: ({ w }) => {
		const hold = useHeld(Workspace, { workspace: w }, NO_READ);
		return useWatch(hold.kind === "ready" ? hold.held.plain.info : undefined);
	},
	useWorkspace: ({ w }) => useWorkspace(w, INFO),
};

counts.identity.names = Object.keys(FIXTURES);

/**
 * The inputs the fixtures get, the same objects in every render: the session `s` where given, else `w`, a workspace
 * that is no session (the session hooks then answer their loading state, as on any other page).
 */
function useInputs(w: WorkspaceId, t: ThingId, s?: string | null, request?: RequestId): Inputs {
	return useMemo(
		() => ({
			w,
			t,
			// An id from the address: a test makes it where it comes in.
			session: (s ?? w) as SessionId,
			request,
			target: { kind: "workspace", workspace: w },
			moved: { moving: "thing", from: w, thing: t, kind: NO_KIND, name: "Bell" },
			held: [{ workspace: w }],
		}),
		[w, t, s, request],
	);
}

/** Every fixture's answer, compared at each commit with the last one's (see the file's head). */
export function IdentityProbe(props: {
	readonly w: WorkspaceId;
	readonly t: ThingId;
	readonly s: string | null;
	readonly request?: RequestId | undefined;
}) {
	const [bumps, setBumps] = useState(0);
	const inputs = useInputs(props.w, props.t, props.s, props.request);
	// The fixtures run in a fixed order in every render: each a hook call at the same place.
	const answers = Object.entries(FIXTURES).map(([name, fixture]) => [name, used(fixture(inputs))] as const);
	useLayoutEffect(() => {
		const seen = counts.identity;
		for (const [name, answer] of answers) {
			seen.kinds[name] =
				typeof answer === "object" && answer !== null && "kind" in answer
					? String(answer.kind)
					: answer === undefined
						? "undefined"
						: "defined";
		}
		const last = previous;
		previous = { bumps, answers: new Map(answers) };
		if (!seen.armed || last === undefined) return;
		seen.renders += 1;
		if (last.bumps === bumps) seen.foreign += 1;
		for (const [name, answer] of answers) {
			if (!Object.is(last.answers.get(name), answer)) seen.changed[name] = (seen.changed[name] ?? 0) + 1;
		}
	});
	return (
		<section data-identity="">
			<button type="button" data-identity-bump="" onClick={() => setBumps(bumps + 1)}>
				bump {bumps}
			</button>
		</section>
	);
}

/**
 * `answer`, each member a ready hold among it read got: the probes use what the fixtures read (their point is the
 * answer's identity), so no member is reported read and never used (`read-tracker.ts`).
 */
function used<T>(answer: T): T {
	for (const hold of Array.isArray(answer) ? answer : [answer]) {
		if (typeof hold !== "object" || hold === null || hold.kind !== "ready" || !("held" in hold)) continue;
		const { data } = hold.held as { readonly data: Readonly<Record<string, unknown>> };
		for (const member of Object.keys(data)) void data[member];
	}
	return answer;
}

/** The last commit's bump and answers. */
let previous: { readonly bumps: number; readonly answers: ReadonlyMap<string, unknown> } | undefined;

/** The hooks the loop pattern runs over (the audit's worst, and a page's own answers). */
const LOOPED = [
	"useWorkspace",
	"useThing",
	"useThings",
	"useArchived",
	"useSheet",
	"usePreference",
	"usePageView",
	"useAction",
] as const;

/** One parent per looped hook, each re-rendered by a bump. */
export function LoopsProbe({ w, t }: { readonly w: WorkspaceId; readonly t: ThingId }) {
	const [bumps, setBumps] = useState(0);
	const inputs = useInputs(w, t);
	return (
		<section data-loops={bumps}>
			<button type="button" data-loops-bump="" onClick={() => setBumps(bumps + 1)}>
				bump
			</button>
			{LOOPED.map((name) => (
				<LoopParent key={name} name={name} inputs={inputs} bumps={bumps} />
			))}
		</section>
	);
}

/** A parent keeping what its child reflects up, its renders counted (once per commit: StrictMode renders twice). */
function LoopParent(props: { readonly name: string; readonly inputs: Inputs; readonly bumps: number }) {
	const [, setDerived] = useState<unknown>(undefined);
	useLayoutEffect(() => {
		counts.loops.renders[props.name] = (counts.loops.renders[props.name] ?? 0) + 1;
	});
	return <LoopChild {...props} reflect={setDerived} />;
}

/** The pattern: a value memoized on the hook's answer, reflected into the parent's state by an effect. */
function LoopChild({
	name,
	inputs,
	bumps,
	reflect,
}: {
	readonly name: string;
	readonly inputs: Inputs;
	readonly bumps: number;
	readonly reflect: (value: unknown) => void;
}) {
	const answer = used(FIXTURES[name]!(inputs));
	const derived = useMemo(() => ({ answer }), [answer]);
	useEffect(() => {
		counts.loops.reflected[name] = (counts.loops.reflected[name] ?? 0) + 1;
		reflect(derived);
	}, [derived, reflect, name]);
	// Runs after the reflection of the same commit: the bump's passive effects ran.
	useEffect(() => {
		counts.loops.flushed[name] = bumps;
	});
	return null;
}

/** The answers each fresh hook gave, kept to count them. */
const answers = { thing: new Set<unknown>(), sheet: new Set<unknown>(), things: new Set<unknown>() };

/** `useThing` of the bell, `useSheet` and `useThings`, each with a memo keyed on its answer beside a fresh read. */
export function FreshProbe({ w, t }: { readonly w: WorkspaceId; readonly t: ThingId }) {
	const held = useThing(BellKind, w, t as IdOf<typeof BellKind>, NO_READ);
	const can = held.kind === "ready" ? held.held.can : undefined;
	const hearMemo = useMemo(() => held.kind === "ready" && held.held.can.hear !== undefined, [held]);
	const sheet = useSheet();
	const openMemo = useMemo(() => sheet.isOpen("fresh"), [sheet]);
	const [flag, setFlag] = usePreference(Flag);
	const listed = useThings(w);
	const rowsMemo = useMemo(
		() => (listed.kind === "ready" ? listed.rows.map(({ thing }) => thing).join(" ") : ""),
		[listed],
	);
	answers.thing.add(held);
	answers.sheet.add(sheet);
	answers.things.add(listed);
	return (
		<section
			data-fresh=""
			data-hear-now={String(can?.hear !== undefined)}
			data-hear-memo={String(hearMemo)}
			data-thing-answers={answers.thing.size}
			// The sheet's own entry in the history, read at render: whether it is open, not through the hook.
			data-open-now={String(history.state?.roamSheet !== undefined)}
			data-open-memo={String(openMemo)}
			data-sheet-answers={answers.sheet.size}
			data-rows-memo={rowsMemo}
			data-things-answers={answers.things.size}
			data-outer={String(sheet.isOpen("outer"))}
			data-inner={String(sheet.isOpen("inner"))}
			data-flag={String(flag)}
		>
			<button type="button" data-fresh-open="" onClick={() => sheet.open("fresh")}>
				open
			</button>
			<button type="button" data-fresh-outer="" onClick={() => sheet.open("outer")}>
				outer
			</button>
			{/* Its `ended` reads the outer sheet as the coordinator has it then, kept on the body. */}
			<button
				type="button"
				data-fresh-inner=""
				onClick={() =>
					sheet.open("inner", {
						ended: () => {
							document.body.dataset.outerAtEnd = String(sheet.isOpen("outer"));
						},
					})
				}
			>
				inner
			</button>
			<button type="button" data-fresh-flag="" onClick={() => void setFlag(!flag, BACKGROUND_CONTEXT)}>
				flag
			</button>
			<Grants w={w} t={t} />
		</section>
	);
}

/** The bell's params in `w`: the same object while `w` and `t` stay. */
function useBellParams(w: WorkspaceId, t: ThingId) {
	return useMemo(() => ({ workspace: w, thing: t as IdOf<typeof BellKind> }), [w, t]);
}

/**
 * A grant change as a component reads it now: the thing's `can` read at render (`data-grant-now`), a memo keyed on the
 * hold's answer (`data-grant-memo`), a `memo` child given `can` (a snapshot: a new object when the grant changes,
 * `data-grant-nested`), and `useHeldEach`'s answers each in a `memo` child of its own (`data-grant-all-memo`).
 */
function Grants({ w, t }: { readonly w: WorkspaceId; readonly t: ThingId }) {
	const params = useBellParams(w, t);
	const hold = useHeld(BellKind.contract, params, NO_READ);
	const can = hold.kind === "ready" ? hold.held.can : undefined;
	const hears = useMemo(() => hold.kind === "ready" && hold.held.can.hear !== undefined, [hold]);
	const each = useHeldEach(
		BellKind.contract,
		useMemo(() => [params], [params]),
		NO_READ,
	);
	return (
		<p data-grants="" data-grant-now={String(can?.hear !== undefined)} data-grant-memo={String(hears)}>
			<NestedHears can={can} />
			{each.map((answer, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: one child per params, in their order.
				<HeldHears key={at} hold={answer} />
			))}
		</p>
	);
}

/** A `memo` child given the thing's `can`: it renders again when the grant changes, its snapshots new. */
const NestedHears = memo(function NestedHears({ can }: { readonly can: { readonly hear?: object } | undefined }) {
	return <span data-grant-nested={String(can?.hear !== undefined)} />;
});

/** One of `useHeldEach`'s answers, a `memo` child: its memo keyed on the answer, new when the grant changes. */
const HeldHears = memo(function HeldHears({ hold }: { readonly hold: Hold<typeof BellKind.contract> }) {
	const hears = useMemo(() => hold.kind === "ready" && hold.held.can.hear !== undefined, [hold]);
	return <span data-grant-all-memo={String(hears)} />;
});
