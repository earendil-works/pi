// The hooks probe's page (the things layer's page hooks' browser tests): the bell's page entry (`thingPage`, one view)
// and the page's one slot showing one hook, chosen by the address's `?probe=`: `view` (thing `t` in `w` through
// `ThingPart` with `part=`: its kind's registered view as its holder draws it, the kind from `Locate`; `views`: two of
// them side by side, as two panes showing one thing), `thing`
// (`useThing` of the bell `t` in `w`), `workspace` (`useWorkspace(w)`), `names` (`useNames`), `agent` (`n` components
// naming session `s` through its own hold, `useWorkspace(s)`, "an agent" until it is ready), `action`
// (`useAction` on the bell), `texts` (`useMessageText` and `useErrorText`), `events` (`useEvents` on the bell's
// `rang`: a listener that can re-render and unmount, and a control that stays), and the identity probes `identity`,
// `loops` and `fresh` (`identity.tsx`, with the bell `t` in `w`; `identity` with the session `s` and `request` too).
// With `lazy` the hook mounts only on a click (`[data-mount]`), so a test can hold back the page's link frames first.
// What a test counts is kept in `globalThis.hooksProbe`. Test code: plain elements.

import {
	BACKGROUND_CONTEXT,
	type Context,
	defineFacet,
	type EventMember,
	type IdOf,
	type KindName,
	type MessageData,
	type RequestId,
	type SessionId,
	type ThingId,
	Translations,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	command,
	type Held,
	PageConnection,
	SettingsIcon,
	ThingPart,
	type ThingViewProps,
	thingPage,
	useAction,
	useErrorText,
	useEvents,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useThing,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { PageRoot, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { BellKind, messages, PARTIAL } from "./contract.ts";
import { FreshProbe, IdentityProbe, LoopsProbe, Ring } from "./identity.tsx";
import { hooksProbePlugin } from "./plugin.ts";

/** A hold reading no member. */
const NO_READ = [] as const;

/** What the workspace probe reads. */
const INFO = ["info"] as const;

/** What the probe counts for a test to read (`globalThis.hooksProbe`). */
const seen = {
	/** The bell view's mounts. */
	mounts: 0,
	/** Each answer the bell view's hold gave (its kind), in order: a new entry per new answer object. */
	states: [] as string[],
	/** The page's connection states, in order. */
	connections: [] as string[],
	/** Renders per events listener. */
	renders: {} as Record<string, number>,
	/** Subscriptions (`on` calls) per events listener. */
	ons: {} as Record<string, number>,
	/** Each event heard: by which listener, the render its listener came from, the count. */
	heard: [] as { readonly who: string; readonly render: number; readonly n: number }[],
	/** How many functions `useMessageText` and `useErrorText` answered the texts probe. */
	textFunctions: 0,
	errorFunctions: 0,
};
Object.assign(globalThis, { hooksProbe: seen });

export default defineFacet((_host, self) => {
	command(self, Ring);
	self.contribute(PageRoot, HooksProbe);
	thingPage(self, BellKind, {
		title: messages.message("kindTitle"),
		icon: SettingsIcon,
		views: [
			{ id: hooksProbePlugin.view("bell"), title: messages.message("view"), area: "main", component: BellView },
		],
	});
	self.contribute(Translations, [...messages.translations, ...PARTIAL]);
});

/** The probe the address names, mounted at once or (`lazy`) on a click. */
function HooksProbe() {
	useRoute();
	const query = new URLSearchParams(location.search);
	const [mounted, setMounted] = useState(query.get("lazy") === null);
	const connection = useRegistry(PageConnection);
	useEffect(() => {
		if (connection !== undefined) seen.connections.push(connection);
	}, [connection]);
	return (
		<main data-hooks-probe>
			<button type="button" data-mount onClick={() => setMounted(true)}>
				mount
			</button>
			{mounted && (
				<div data-host>
					<Probe query={query} />
				</div>
			)}
		</main>
	);
}

/** One hook. */
function Probe({ query }: { readonly query: URLSearchParams }) {
	// The address is where the probe's ids come from: made here, once.
	const w = (query.get("w") ?? "") as WorkspaceId;
	const t = (query.get("t") ?? "") as ThingId;
	switch (query.get("probe")) {
		case "view":
			return <ThingPart workspace={w} thing={t} part={(query.get("part") ?? "") as ViewId} />;
		case "views":
			return (
				<div style={{ display: "flex", gap: 8 }}>
					<div data-pane="1" style={{ flex: 1, height: 300 }}>
						<ThingPart workspace={w} thing={t} part={(query.get("part") ?? "") as ViewId} />
					</div>
					<div data-pane="2" style={{ flex: 1, height: 300 }}>
						<ThingPart workspace={w} thing={t} part={(query.get("part") ?? "") as ViewId} />
					</div>
				</div>
			);
		case "thing":
			return <ThingState workspace={w} thing={t} />;
		case "workspace":
			return <WorkspaceState workspace={w} />;
		case "names":
			return <NamesProbe />;
		case "agent":
			return <AgentProbe session={(query.get("s") ?? "") as SessionId} count={Number(query.get("n") ?? "1")} />;
		case "action":
			return <HeldBell workspace={w} thing={t} render={(ref) => <ActionProbe bell={ref} />} />;
		case "texts":
			return <TextsProbe />;
		case "events":
			return <HeldBell workspace={w} thing={t} render={(ref) => <EventsProbe bell={ref} />} />;
		case "identity":
			return (
				<IdentityProbe
					w={w}
					t={t}
					s={query.get("s")}
					request={(query.get("request") ?? undefined) as RequestId | undefined}
				/>
			);
		case "loops":
			return <LoopsProbe w={w} t={t} />;
		case "fresh":
			return <FreshProbe w={w} t={t} />;
		default:
			return null;
	}
}

/**
 * The bell's view: its count and a Ring button; it counts its mounts and the answers its hold gave (its own `useThing`
 * of the bell, the page's one reference).
 */
function BellView({ workspace, thing, held }: ThingViewProps<typeof BellKind>) {
	const hold = useThing(BellKind, workspace, thing, NO_READ);
	useEffect(() => {
		seen.mounts += 1;
	}, []);
	useEffect(() => {
		seen.states.push(hold.kind);
	}, [hold]);
	const rings = useWatch(held.can.hear?.rings);
	const ring = held.can.pull;
	return (
		<section data-bell data-rings={rings ?? ""}>
			{ring && (
				<button type="button" data-ring onClick={() => void ring.ring({}, BACKGROUND_CONTEXT)}>
					ring
				</button>
			)}
		</section>
	);
}

/** `useThing` of the bell: its answer, and with a reference what its ticks give and its count. */
function ThingState({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
	const hold = useThing(BellKind, workspace, thing as IdOf<typeof BellKind>, NO_READ);
	const can = hold.kind === "ready" ? hold.held.can : undefined;
	const rings = useWatch(can?.hear?.rings);
	return (
		<p
			data-thing={hold.kind}
			data-hear={String(can?.hear !== undefined)}
			data-pull={String(can?.pull !== undefined)}
			data-rings={rings ?? ""}
		/>
	);
}

/** `useWorkspace`: its answer, and with a reference the workspace's name. */
function WorkspaceState({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useWorkspace(workspace, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	return <p data-workspace={hold.kind} data-name={info?.name ?? ""} />;
}

/** `useNames`: the bell's title, an unknown kind's, a thing without a name and one with. */
function NamesProbe() {
	const names = useNames();
	const shown = [
		names.kind(BellKind.name),
		names.kind("nobody.nothing"),
		names.thing(BellKind.name, undefined),
		names.thing(BellKind.name, ""),
		names.thing(BellKind.name, "Plans"),
		names.thing("nobody.nothing" as KindName, undefined),
	];
	return <p data-names={JSON.stringify(shown)} />;
}

/** `count` components naming session `session`, one fewer on a click. */
function AgentProbe({ session, count }: { readonly session: SessionId; readonly count: number }) {
	const [shown, setShown] = useState(count);
	return (
		<section data-agents={shown}>
			<button type="button" data-fewer onClick={() => setShown(shown - 1)}>
				fewer
			</button>
			{Array.from({ length: shown }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the components are alike; the last goes first.
				<AgentName key={i} session={session} />
			))}
		</section>
	);
}

/** One component naming an agent: its session's name through the session's hold, "an agent" until it is ready. */
function AgentName({ session }: { readonly session: SessionId }) {
	const hold = useWorkspace(session, INFO);
	return <span data-agent>{hold.kind === "ready" ? hold.held.data.info.name : "an agent"}</span>;
}

/** `render` with the bell held (`useThing`) once it is ready. */
function HeldBell({
	workspace,
	thing,
	render,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly render: (held: Held<typeof BellKind.contract>) => ReactNode;
}) {
	const hold = useThing(BellKind, workspace, thing as IdOf<typeof BellKind>, NO_READ);
	return hold.kind === "ready" ? render(hold.held) : <p data-thing={hold.kind} />;
}

/**
 * `useAction` ringing the bell, or asking it to refuse, through `run` (one call at a time) or `overlap` (never busy):
 * whether a call runs, and the last failure's text.
 */
function ActionProbe({ bell }: { readonly bell: Held<typeof BellKind.contract> }) {
	const action = useAction(bell.can.pull);
	const ring = bell.can.pull;
	const run = (refuse: boolean) => action.run((ctx: Context) => ring!.ring({ refuse }, ctx));
	const overlap = (refuse: boolean) => action.overlap((ctx: Context) => ring!.ring({ refuse }, ctx));
	return (
		<section data-action data-pending={String(action.pending)} data-error={action.error ?? ""}>
			<button type="button" data-ring onClick={() => run(false)}>
				ring
			</button>
			<button type="button" data-refuse onClick={() => run(true)}>
				refuse
			</button>
			<button type="button" data-overlap-ring onClick={() => overlap(false)}>
				ring, overlapping
			</button>
			<button type="button" data-overlap-refuse onClick={() => overlap(true)}>
				refuse, overlapping
			</button>
		</section>
	);
}

/** A message of the probe's per key, a failure with a message of the probe's, and two without. */
const KEYS = ["chain1", "chain2", "chain3"] as const;

/** The functions `useMessageText` and `useErrorText` answered the texts probe. */
const answered = { text: new Set<unknown>(), error: new Set<unknown>() };

/** `useMessageText` and `useErrorText`: their texts, the page's locale, and a button that only re-renders. */
function TextsProbe() {
	const text = useMessageText();
	const errorText = useErrorText();
	const { locale } = useMessages(messages);
	const [renders, setRenders] = useState(0);
	// Every function each hook answered, kept: how many differ is what a test reads.
	answered.text.add(text);
	answered.error.add(errorText);
	seen.textFunctions = answered.text.size;
	seen.errorFunctions = answered.error.size;
	const refused = { details: { message: messages.message("tooLoud") } };
	const texts = [
		...KEYS.map((key) => text(messages.message(key) as MessageData)),
		errorText(refused),
		errorText(new Error("plain failure")),
		errorText("a string"),
	];
	return (
		<section data-texts={JSON.stringify(texts)} data-locale={locale ?? ""} data-renders={renders}>
			<button type="button" data-rerender onClick={() => setRenders(renders + 1)}>
				rerender
			</button>
		</section>
	);
}

/** `useEvents` on the bell: a Ring button, the listener `a` (re-render, unmount) and the `control` listener. */
function EventsProbe({ bell }: { readonly bell: Held<typeof BellKind.contract> }) {
	const [a, setA] = useState(true);
	const ring = bell.can.pull;
	return (
		<section data-events>
			{ring && <RingButton ring={(ctx) => ring.ring({}, ctx)} />}
			<button type="button" data-unmount-a onClick={() => setA(false)}>
				unmount a
			</button>
			{a && <Listener name="a" bell={bell} />}
			<Listener name="control" bell={bell} />
		</section>
	);
}

/**
 * Rings the bell and shows how many rings were answered (`data-rung`): its own state, so the listeners beside it
 * never render.
 */
function RingButton({ ring }: { readonly ring: (ctx: Context) => Promise<number> }) {
	const [rung, setRung] = useState(0);
	return (
		<button
			type="button"
			data-ring
			data-rung={rung}
			onClick={() => void ring(BACKGROUND_CONTEXT).then(() => setRung((n) => n + 1))}
		>
			ring
		</button>
	);
}

/**
 * One listener of `rang` (`undefined` without Hear): its renders and subscriptions counted, a new listener function
 * every render (it names the render it came from), and a button that re-renders it.
 */
function Listener({ name, bell }: { readonly name: string; readonly bell: Held<typeof BellKind.contract> }) {
	const [renders, setRenders] = useState(0);
	const render = (seen.renders[name] ?? 0) + 1;
	seen.renders[name] = render;
	const member = bell.can.hear?.rang;
	// The member as the hook gets it, its subscriptions counted: one wrapper per member, as the member is one object.
	const counted = useMemo(
		(): EventMember<{ n: number }> | undefined =>
			member && {
				on: (listener, ctx) => {
					seen.ons[name] = (seen.ons[name] ?? 0) + 1;
					return member.on(listener, ctx);
				},
			},
		[member, name],
	);
	useEvents(counted, (event) => seen.heard.push({ who: name, render, n: event.value.n }));
	return (
		<p data-listener={name} data-member={String(member !== undefined)} data-renders={renders}>
			<button type="button" data-rerender={name} onClick={() => setRenders(renders + 1)}>
				rerender
			</button>
		</p>
	);
}
