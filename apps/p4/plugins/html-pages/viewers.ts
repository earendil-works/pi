// Who has a page open now and code run in one of their frames, on the server: `PageViewer` served, and one host-wide
// hub behind it (`Viewers`). Each open frame holds a `PageViewer` with an id of its own; Chord's presence
// (`host.references`) lists the holds, so a closed tab or a dropped link takes a frame out in that batch. Nothing is
// stored: the frames' sizes and the asks waiting for an answer live in memory, as long as the hub.
//
// `run` puts an ask on the frame's `asks`; the frame runs it and answers through `answer`, which settles the waiting
// call; a frame that doesn't answer in time (a tab asleep, closed) settles it as an error.

import {
	type Admission,
	type Admit,
	allow,
	arr,
	constant,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	int,
	map,
	method,
	obj,
	opt,
	type P4Principal,
	type Presence,
	str,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey, callerOfPrincipal, Gives } from "@earendil-works/p4/v1/server";
import {
	PageAsk,
	PageAskAnswer,
	type PageId,
	PageSeen,
	PageViewer,
	PageViewerRow,
	RUN_WAIT_MS,
	RunAnswer,
} from "./contract.ts";
import { htmlPagesPlugin } from "./plugin.ts";

/** Every page's open frames and the asks waiting in them, by page and by frame (see the file's head). */
export const Viewers = htmlPagesPlugin.local("viewers", {
	version: 1,
	params: {},
	members: {
		/** The open frames of each page, by page id, the oldest first. */
		byPage: map(arr(PageViewerRow)),
		/** The asks waiting in each frame, by viewer id. */
		asks: map(arr(PageAsk)),
		/** Frame `viewer`'s size and whether its tab is in front. */
		seen: method(obj({ viewer: str(), seen: PageSeen })),
		/** Runs `code` in frame `viewer` of page `page`; answers what it returned or threw. */
		run: method(obj({ page: str(), viewer: str(), code: str(), waitMs: opt(int()) }), RunAnswer),
		/** Frame `viewer`'s answer to one of its asks. */
		answer: method(obj({ viewer: str(), answer: PageAskAnswer })),
	},
});

/** What the hub keeps of a frame besides its hold: its size, whether it is in front, and since when it is open. */
type Seen = { width: number; height: number; visible: boolean; since: EpochMs };

/** An ask waiting for its frame's answer. */
type Waiting = { viewer: string; settle: (answer: RunAnswer) => void };

/** Serves `Viewers` and `PageViewer` on `host`. */
export function serveViewers(host: FacetHost<P4Principal>): void {
	host.serve(Viewers, (_params, self) => {
		const seen = self.writable<Readonly<Record<string, Seen>>>({});
		const asks = self.writable<Readonly<Record<string, readonly PageAsk[]>>>({});
		const waiting = new Map<string, Waiting>();
		const settle = (id: string, answer: RunAnswer) => {
			const ask = waiting.get(id);
			if (ask === undefined) return;
			waiting.delete(id);
			const left = (asks.value[ask.viewer] ?? []).filter((row) => row.id !== id);
			const { [ask.viewer]: _dropped, ...rest } = asks.value;
			asks.set(left.length === 0 ? rest : { ...rest, [ask.viewer]: left });
			ask.settle(answer);
		};
		return {
			byPage: self.derive([host.references(PageViewer), seen], ([references, sizes]) => byPage(references, sizes)),
			// Cast: the map's rows are read-only here, Chord's map takes them as they are.
			asks: self.derive([asks], ([by]) => by as Record<string, PageAsk[]>),
			seen: async ({ viewer, seen: next }) => {
				const since = seen.value[viewer]?.since ?? epochNow();
				seen.set({ ...seen.value, [viewer]: { ...next, since } });
				return null;
			},
			run: ({ page, viewer, code, waitMs }) => {
				const open = host
					.references(PageViewer)
					.value.some(({ params }) => params.page === page && params.viewer === viewer);
				if (!open) return Promise.resolve({ ok: false, error: `html-pages: no open frame ${viewer} of this page` });
				const id = uuidv7();
				return new Promise<RunAnswer>((resolve) => {
					const timer = setTimeout(
						() => settle(id, { ok: false, error: "html-pages: the frame did not answer in time" }),
						waitMs ?? RUN_WAIT_MS,
					);
					waiting.set(id, {
						viewer,
						settle: (answer) => {
							clearTimeout(timer);
							resolve(answer);
						},
					});
					asks.set({ ...asks.value, [viewer]: [...(asks.value[viewer] ?? []), { id, code }] });
				});
			},
			answer: async ({ viewer, answer }) => {
				// Only the frame that was asked settles its ask.
				if (waiting.get(answer.id)?.viewer !== viewer) return null;
				settle(answer.id, answerOf(answer));
				return null;
			},
		};
	});
	host.serve(
		PageViewer,
		({ viewer }, _principal, _admitted, self) => {
			const hub = self.get(Viewers, {});
			return {
				asks: self.derive([hub.asks], ([by]) => by[viewer] ?? NONE),
				seen: (seen, ctx) => hub.seen({ viewer, seen }, ctx),
				answer: (answer, ctx) => hub.answer({ viewer, answer }, ctx),
			};
		},
		{ admit: reader },
	);
}

const NONE: PageAsk[] = [];

/** A frame's answer as `run` answers it: the value its JSON text says, or its error. */
function answerOf({ ok, json, error }: PageAskAnswer): RunAnswer {
	if (!ok) return { ok: false, error: error ?? "html-pages: the code failed" };
	if (json === undefined) return { ok: true, value: null };
	try {
		return { ok: true, value: JSON.parse(json) };
	} catch {
		return { ok: false, error: "html-pages: the frame answered no JSON" };
	}
}

/** The open frames by page (`references`: one per hold; a person's only), each with what it said of itself. */
function byPage(
	references: readonly Presence<typeof PageViewer, P4Principal>[],
	seen: Readonly<Record<string, Seen>>,
): Record<string, PageViewerRow[]> {
	const by: Record<string, PageViewerRow[]> = {};
	for (const { params, principal } of references) {
		if (principal?.kind !== "person") continue;
		const own = seen[params.viewer];
		const row: PageViewerRow = {
			viewer: params.viewer,
			by: callerOfPrincipal(principal),
			name: principal.name,
			version: params.version,
			width: own?.width ?? 0,
			height: own?.height ?? 0,
			visible: own?.visible ?? true,
			since: own?.since ?? epochNow(),
		};
		const rows = by[params.page];
		if (rows === undefined) by[params.page] = [row];
		else rows.push(row);
	}
	return by;
}

const OPEN: Admission<Record<string, never>> = allow({});

const NO_READ: Admission<never> = deny("html-pages: no access to this page");

/** `PageViewer`'s admission: a person who may read the page where they see it (live); nobody else. */
const reader: Admit<typeof PageViewer, P4Principal> = ({ workspace, page }, principal, self) => {
	if (principal.kind !== "person") return constant(NO_READ);
	const { answers } = self.get(Gives, { workspace: workspace as WorkspaceId, callerKey: callerKey(principal) });
	// Own keys only: a page id is no key of the object's prototype.
	return self.derive([answers], ([given]) =>
		Object.hasOwn(given, page) && reads(given[page as PageId]!.ticks) ? OPEN : NO_READ,
	);
};

/** Whether ticks `ticks` let their holder read a page: Read, or Write, which gives it. */
function reads(ticks: readonly string[]): boolean {
	return ticks.includes("read") || ticks.includes("write");
}
