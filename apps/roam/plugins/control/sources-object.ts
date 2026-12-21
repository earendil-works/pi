// `pi.control.sources` on the server (target §21, "Plugin sources"): the plugin sources as the owner, the command and
// the agents use them, over the base's `ServerRuntime.plugins.sources`. Its rows are the base's list with each source's
// plugins, its step under way and its last update check (only while that judged what is listed now). Two lanes, each a
// queue of its own: a network lane (lookups and the stagings of updates and retries: one fetch at a time) and a mutation
// lane (submissions: dependencies, then the change queue's turn), so a submission never waits behind a fetch; update
// checks run beside both, one run at a time. A lookup's staged copy waits for the install as a ticket (an hour), owned
// by one install from the moment it takes it. The live reconcile follows the list once it is ready: a file or app source
// whose case needs work gets one stage and one `follow` (never again for the same inputs: the base remembers a
// failure); the device policy's are the start's. The schedule checks for updates at the start of a server (once, not
// at a reload of this plugin), then a day after the last run, and on a press. A reload ends the object: its stagings'
// commands killed, the tickets' copies deleted; nothing committed is touched.

import {
	type Artifact,
	arr,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type EpochMs,
	epochNow,
	epochOf,
	type FacetHost,
	type FollowObserver,
	int,
	invalid,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	type PluginName,
	PluginName as PluginNameSchema,
	type PluginRow,
	type PluginSourceKey,
	sleep,
	sortedSplices,
	switchedOff,
	uuidv7,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	type ListedSource,
	ServerRuntime,
	type SourcesListing,
	type Staged,
	type StageResult,
	type Submitted,
} from "@earendil-works/pi-roam/v1/server";
import {
	type InstallAnswer,
	type PreviewPlugin,
	SOURCE_METHODS,
	SOURCE_TEXT,
	type SourcePreview,
	SourceRow,
	SourceRowOrder,
	type SourceState,
	type SourcesChanged,
	UpdatesState,
} from "./contract.ts";
import { controlPlugin } from "./plugin.ts";
import { SourcesStore, type SourceUpdateRow } from "./sources-store.ts";
import { checkSources } from "./update-checks.ts";

/** The plugin sources' object: the rows, the checks' schedule, and every source method (with `add`: look up and install). */
export const SourcesObject = controlPlugin.local("sources", {
	// 3: a source's state `needs_p4` is `needs_pi_roam` (`SourceState`).
	version: 3,
	params: {},
	members: {
		rows: SourceRowOrder,
		updates: UpdatesState,
		/** How many sources have an update available (the chip's `updates`). */
		available: int({ min: 0 }),
		/** The rows now, whole: what the command and the agents list. */
		list: method(obj({}), arr(SourceRow)),
		...SOURCE_METHODS,
		/** Looks a source up and installs it in one call, without a confirm: the agents', `install --yes`. */
		add: method(
			obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT), turnOn: arr(PluginNameSchema) }),
			SOURCE_METHODS.install.result,
		),
	},
});

/** A step under way on a source, shown on its row. */
type Step = Extract<SourceState, { kind: "working" }>["step"];

/** How long a lookup's staged copy waits for its install. */
const TICKET_MS = 60 * 60_000;

/** When this server process started: the schedule's first check is once per process, not per reload of this plugin. */
const STARTED = epochOf(performance.timeOrigin);

/** How long after the last run the checks run again. */
const DAY = 24 * 60 * 60_000;

/** What a source text naming nothing listed is refused with. */
const NOT_LISTED = "control: no such plugin source is listed";

/** Serves `pi.control.sources` on `host`. */
export function serveSourcesObject(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SourcesObject, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const sources = () => runtime.value.plugins.sources;
		const store = self.get(SourcesStore, {});
		const listing = self.follow((observer, ctx) => sources().listed(observer, ctx));
		const discovery = self.follow((observer, ctx) => runtime.value.plugins.discovery(observer, ctx));
		const steps = self.writable<ReadonlyMap<PluginSourceKey, Step>>(new Map());
		const results = self.writable<ReadonlyMap<PluginSourceKey, SourceUpdateRow>>(new Map());
		const checking = self.writable(false);
		const network = new Lane();
		const mutation = new Lane();
		const tickets = new Map<string, { readonly staged: Staged; readonly timer: NodeJS.Timeout }>();
		const inFlight = new Set<PluginSourceKey>();
		// Sources the list changed for while their follow was in flight: looked at again once it settles.
		const missed = new Set<PluginSourceKey>();
		/** The object's own context once live: work started for a caller runs in it to its end. */
		let own: Context = BACKGROUND_CONTEXT;
		/** Whether the object is live: the live reconcile starts nothing before (work started then would outlive a reload). */
		let live = false;
		/** Wakes the schedule to compute its due time again. */
		let wake = () => {};

		const setStep = (source: PluginSourceKey, step: Step | undefined) => {
			const next = new Map(steps.value);
			if (step === undefined) next.delete(source);
			else next.set(source, step);
			steps.set(next);
		};
		const listed = (): readonly ListedSource[] => {
			const now = listing.value;
			return now.kind === "ready" ? now.sources : [];
		};
		const listedOf = (source: PluginSourceKey): ListedSource => {
			const found = listed().find((each) => each.source === source);
			if (found === undefined) throw invalid("args", NOT_LISTED);
			return found;
		};
		// Each repository's plugins, grouped once per discovery (a step or a check changes the rows, not this).
		const byRepository = self.derive([discovery], ([found]) => pluginsByRepository(found.plugins));
		// In the ordered member's order (by key), as its splices need: the base lists by layer, then as added.
		const rows = self.derive([listing, byRepository, steps, results], ([now, grouped, under, checked]) =>
			now.kind === "ready"
				? now.sources
						.map((source) => rowOf(source, grouped[source.repository] ?? [], under, checked))
						.sort((a, b) => SourceRowOrder.compare(a, b))
				: [],
		);

		/** Takes `staged` as a ticket (a newer lookup of its source replaces an older one); answers the preview. */
		const ticketOf = (staged: Staged): SourcePreview => {
			for (const [id, entry] of tickets) {
				if (entry.staged.source !== staged.source) continue;
				tickets.delete(id);
				clearTimeout(entry.timer);
				void sources().discard(entry.staged, own);
			}
			const id = uuidv7();
			const timer = setTimeout(() => {
				if (tickets.get(id)?.staged !== staged) return;
				tickets.delete(id);
				void sources().discard(staged, own);
			}, TICKET_MS);
			timer.unref();
			tickets.set(id, { staged, timer });
			return previewOf(id, staged, discovery.value.plugins);
		};

		/** Installs `staged` (owned by this call from now on): its copy discarded if anything stops it before the commit. */
		const installStaged = async (
			staged: Staged,
			turnOn: readonly PluginName[],
			ctx: Context,
		): Promise<InstallAnswer> => {
			const unoffered = turnOn.filter((name) => !staged.offered.includes(name));
			if (unoffered.length > 0) {
				await sources().discard(staged, own);
				return { kind: "refused", why: `${unoffered.join(", ")} can't be turned on with this install` };
			}
			let started = false;
			try {
				return await mutation.run(async () => {
					started = true;
					setStep(staged.source, "installing");
					let submitted: Submitted;
					try {
						submitted = await sources().submit([{ kind: "add", staged, turnOn }], own);
					} finally {
						setStep(staged.source, undefined);
					}
					const answer = installAnswer(staged, submitted);
					// The requirements asked on, after the install's rollout: 1666's switch, its answer carried whole.
					if (answer.kind !== "installed" || turnOn.length === 0) return answer;
					const request = { plugins: [...turnOn], on: true };
					return { ...answer, switched: await runtime.value.plugins.change({ kind: "switch", request }, own) };
				}, ctx);
			} catch (error) {
				if (!started) await sources().discard(staged, own);
				throw error;
			}
		};

		/**
		 * Stages `request` (exactly `target` when given) in the network lane for the caller `ctx`, then `then` with what it
		 * staged; a copy staged for a caller that left meanwhile is discarded there, never left to the next start.
		 */
		const staging = <T>(
			request: string,
			target: Artifact | undefined,
			then: (result: StageResult) => T,
			ctx: Context,
		): Promise<T> =>
			network.run(async () => {
				const result = await sources().stage(request, target, own);
				if (result.kind !== "staged" || ctx.abortSignal?.aborted !== true) return then(result);
				await sources().discard(result, own);
				// Nobody waits for it: the caller's own abort.
				throw ctx.abortSignal.reason;
			}, ctx);

		/** Stages `source` again (its request, exactly `target` when given) in the network lane, for the caller `ctx`. */
		const stageAgain = async (source: ListedSource, target: Artifact | undefined, ctx: Context) => {
			setStep(source.source, "fetching");
			try {
				return await staging(source.request, target, (result) => result, ctx);
			} finally {
				setStep(source.source, undefined);
			}
		};

		/** Discards copies staged for a change whose submission never started (its caller left while it waited). */
		const unsubmitted = async (staged: readonly Staged[]) => {
			for (const each of staged) await sources().discard(each, own);
		};

		/**
		 * Makes `source` match the list and its record (`follow`): a stage first unless nothing needs fetching (a dropped
		 * source, a pending flip, the artifact its case names on disk already), then the submission; an unshadowed source
		 * whose fetch failed is followed without it. The live reconcile's and Retry's.
		 */
		const follow = async (source: ListedSource, ctx: Context): Promise<Submitted> => {
			inFlight.add(source.source);
			try {
				let staged: Staged | undefined;
				// The artifact its case names is the one on disk already (an unshadowed app source approved at the version
				// the file's entry ran): the base follows without a fetch.
				const present =
					source.wanted !== null && source.running !== null && sameArtifact(source.wanted, source.running);
				if (source.case !== "dropped" && source.pending?.kind !== "install" && !present) {
					const result = await stageAgain(source, source.wanted ?? undefined, ctx);
					// An unshadowed source whose approved artifact can't be fetched still follows without it: the dropped
					// file entry's copy stops, the approved one its target.
					if (result.kind !== "staged" && source.case !== "unshadowed") return notStaged(source, result);
					staged = result.kind === "staged" ? result : undefined;
				}
				let started = false;
				try {
					return await mutation.run(async () => {
						started = true;
						setStep(source.source, source.case === "dropped" ? "removing" : "publishing");
						try {
							return await sources().submit(
								[{ kind: "follow", source: source.source, staged, revision: source.revision }],
								own,
							);
						} finally {
							setStep(source.source, undefined);
						}
					}, ctx);
				} catch (error) {
					if (!started && staged !== undefined) await unsubmitted([staged]);
					throw error;
				}
			} finally {
				inFlight.delete(source.source);
				// The list changed while this ran (a newer pi.json generation): the latest inputs get their attempt too.
				const now = missed.delete(source.source)
					? listed().find((each) => each.source === source.source)
					: undefined;
				if (now !== undefined && needsWork(now)) void follow(now, own).catch(() => {});
			}
		};

		/** One run of the update checks, joined by a press while it runs. */
		let run: Promise<void> | undefined;
		const runChecks = (): Promise<void> => {
			run ??= (async () => {
				checking.set(true);
				try {
					const now = epochNow();
					const checked = await checkSources(listed(), (source, ctx) => sources().check(source, ctx), own);
					await store.checked({ results: checked }, own);
					await store.ran({ at: now }, own);
					const next = new Map(results.value);
					for (const result of checked) next.set(result.source, result);
					results.set(next);
				} finally {
					checking.set(false);
					run = undefined;
				}
			})();
			return run;
		};

		/** Whether the checks run on their own: the Pi's `pi.json` says, else the app's switch. */
		const automatic = () => {
			const now = listing.value;
			const file = now.kind === "ready" ? now.updateChecks : null;
			return file === null ? store.schedule.value.automatic : file.value;
		};

		self.onLive(async (ctx) => {
			own = ctx;
			live = true;
			reconcile(listing.value);
			// The object ends: the tickets' copies go (their stagings' commands already end with this context).
			ctx.abortSignal?.addEventListener("abort", () => {
				for (const { staged, timer } of tickets.values()) {
					clearTimeout(timer);
					void sources().discard(staged, BACKGROUND_CONTEXT);
				}
				tickets.clear();
			});
			const stored = await store.updates({}, ctx);
			results.set(new Map(stored.map((row) => [row.source, row])));
			await schedule(ctx);
		});

		/** The schedule: waits for the earliest of the due time and a wake; runs the checks when due. */
		const schedule = async (ctx: Context): Promise<never> => {
			for (;;) {
				const waiting = withCancel(ctx);
				wake = () => waiting.cancel(new Error("woken"));
				const due =
					listing.value.kind === "ready" && automatic() ? dueAt(store.schedule.value.lastRunAt) : undefined;
				try {
					await sleep(due === undefined ? DAY : Math.max(0, due - epochNow()), waiting.context);
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					if (!waiting.context.abortSignal?.aborted) throw error;
					continue;
				}
				if (due !== undefined) await runChecks();
			}
		};

		/**
		 * The live reconcile: once ready, a file or app source whose case needs work gets one attempt per set of inputs.
		 * Starts a follow for each source of `value` that needs work, in the object's own context; none before the object
		 * is live: going live reconciles the list then.
		 */
		const reconcile = (value: SourcesListing) => {
			if (value.kind !== "ready" || !live) return;
			for (const source of value.sources) {
				if (!needsWork(source)) continue;
				if (inFlight.has(source.source)) missed.add(source.source);
				else void follow(source, own).catch(() => {});
			}
		};
		self.on(listing, async ({ value }) => {
			wake();
			if (value.kind !== "ready") return;
			reconcile(value);
			const known = new Set(value.sources.map(({ source }) => source));
			const gone = [...results.value.keys()].filter((source) => !known.has(source));
			if (gone.length === 0) return;
			const next = new Map(results.value);
			for (const source of gone) next.delete(source);
			results.set(next);
			await store.forget({ sources: gone }, own);
		});

		return {
			rows: self.ordered(async (observer: FollowObserver<SourceRow[]>, ctx) => {
				const watch = await rows.watch(ctx);
				let before = watch.value;
				let failed = false;
				watch.start(async (call, context) => {
					if (call.kind === "failed") {
						failed = true;
						return observer.advance(call, context);
					}
					const after = [...call.value];
					// After a failure the next value is told whole, also when it equals the last one.
					const ops = failed ? [["r", after] as const] : sortedSplices(before, after, SourceRowOrder);
					failed = false;
					before = after;
					if (ops.length > 0) observer.advance({ kind: "value", value: after, ops, retired: false }, context);
				});
				return { value: before, detach: () => void watch.stop() };
			}),
			updates: self.derive([store.schedule, listing, checking], ([schedule, now, running]) => {
				const file = now.kind === "ready" ? now.updateChecks : null;
				return {
					lastRunAt: schedule.lastRunAt,
					automatic: file === null ? schedule.automatic : file.value,
					setIn: file?.setIn ?? null,
					running,
				};
			}),
			// From the list and the results alone: the chip follows it, and the plugins' discovery only while rows are watched.
			available: self.derive([listing, results], ([now, checked]) =>
				now.kind === "ready"
					? now.sources.filter((source) => shownUpdate(source, checked)?.result.kind === "available").length
					: 0,
			),
			lookUp: async ({ source, base }, ctx) => {
				const read = sources().request(source, base);
				if (read.kind === "refused") return read;
				if (listed().some((each) => each.source === read.source)) return { kind: "listed", source: read.source };
				// Its ticket taken in the lane: a preview its caller no longer waits for still has an owner.
				return await staging(
					read.request,
					undefined,
					(result) => (result.kind === "staged" ? ticketOf(result) : result),
					ctx,
				);
			},
			cancel: async ({ ticket }) => {
				const entry = tickets.get(ticket);
				if (entry === undefined) return {};
				tickets.delete(ticket);
				clearTimeout(entry.timer);
				await sources().discard(entry.staged, own);
				return {};
			},
			install: async ({ ticket, turnOn }, ctx) => {
				const entry = tickets.get(ticket);
				if (entry === undefined)
					return { kind: "refused", why: "the lookup is gone (an hour, or a newer one): look it up again" };
				// Taken before the first await: from now on only this install may discard the copy.
				tickets.delete(ticket);
				clearTimeout(entry.timer);
				return installStaged(entry.staged, turnOn, ctx);
			},
			add: async ({ source, base, turnOn }, ctx) => {
				const read = sources().request(source, base);
				if (read.kind === "refused") return read;
				if (listed().some((each) => each.source === read.source)) return { kind: "listed", source: read.source };
				// Staged in the lane for this caller: a copy its caller no longer waits for is discarded there.
				const result = await staging(read.request, undefined, (staged) => staged, ctx);
				return result.kind === "staged" ? installStaged(result, turnOn, ctx) : result;
			},
			removeSource: async ({ source }, ctx) => {
				const found = listedOf(source);
				// Who needs its plugins, as discovered before the removal: after it they are gone from discovery.
				const needed = neededByOf(found, discovery.value.plugins);
				const submitted = await mutation.run(async () => {
					setStep(source, "removing");
					try {
						return await sources().submit([{ kind: "remove", source, revision: found.revision }], own);
					} finally {
						setStep(source, undefined);
					}
				}, ctx);
				const removed = submitted.changes.some(({ outcome }) => outcome.kind === "removed");
				return changedOf(submitted, removed ? needed : []);
			},
			update: async ({ source }, ctx) => {
				// Every source with an update its last check found; one named source also without one, resolved now (a
				// check may be older than its registry or branch; a lost copy is left behind this way), unless pinned.
				const targets = (source === undefined ? listed() : [listedOf(source)]).flatMap(
					(each): { readonly each: ListedSource; readonly to: Artifact | undefined }[] => {
						const update = shownUpdate(each, results.value);
						if (update?.result.kind === "available") return [{ each, to: update.result.to }];
						return source === undefined || each.pinned ? [] : [{ each, to: undefined }];
					},
				);
				const early: Submitted["changes"][number][] = [];
				const staged: Staged[] = [];
				let started = false;
				try {
					for (const { each, to } of targets) {
						const result = await stageAgain(each, to, ctx);
						if (result.kind !== "staged") {
							early.push({ source: each.source, label: each.label, outcome: result });
							continue;
						}
						// Staged against a newer record or pi.json than the one its target was chosen from (another change took
						// its turn while this waited in the lane): it would roll that change back.
						const against = result.against;
						if (against.revision !== each.revision || (against.generation ?? null) !== each.generation) {
							await sources().discard(result, own);
							const why = `${each.label} changed since its update was chosen: check again`;
							early.push({ source: each.source, label: each.label, outcome: { kind: "refused", why } });
						}
						// Resolved to what runs already: nothing to update, its copy not kept.
						else if (each.running !== null && sameArtifact(result.artifact, each.running))
							await sources().discard(result, own);
						else staged.push(result);
					}
					if (staged.length === 0)
						return changedOf({ changes: early, rollout: { kind: "none" }, restartNeeded: false }, []);
					const submitted = await mutation.run(async () => {
						started = true;
						for (const each of staged) setStep(each.source, "publishing");
						try {
							return await sources().submit(
								staged.map((each) => ({ kind: "update", staged: each })),
								own,
							);
						} finally {
							for (const each of staged) setStep(each.source, undefined);
						}
					}, ctx);
					return changedOf({ ...submitted, changes: [...early, ...submitted.changes] }, []);
				} catch (error) {
					if (!started) await unsubmitted(staged);
					throw error;
				}
			},
			retrySource: async ({ source }, ctx) => {
				const found = listedOf(source);
				// Ready, running what its list asks: nothing to fetch or flip again.
				if (found.case === "current" && found.pending === null && found.state.kind === "ready") {
					const why = `${found.label} runs what its list asks: nothing to retry (an update installs a newer version)`;
					const outcome = { kind: "refused", why } as const;
					return changedOf(
						{
							changes: [{ source, label: found.label, outcome }],
							rollout: { kind: "none" },
							restartNeeded: false,
						},
						[],
					);
				}
				return changedOf(await follow(found, ctx), []);
			},
			list: async () => rows.value,
			checkUpdates: async (_args, ctx) => {
				await awaitWithContext(runChecks(), ctx);
				wake();
				return rows.value;
			},
			setAutomatic: async ({ on }, ctx) => {
				const now = listing.value;
				if (now.kind === "ready" && now.updateChecks !== null) {
					throw invalid(
						"args",
						`control: pi.json sets the update checks (${now.updateChecks.setIn}): edit the file`,
					);
				}
				await store.setAutomatic({ on }, ctx);
				wake();
				return {};
			},
		};
	});
}

/** One queue of work: each item starts once the ones before it settled; a caller's abort counts until its item starts. */
class Lane {
	#tail: Promise<void> = Promise.resolve();

	/** `work`'s result at its turn; it runs to its end once started, whoever still waits for it. */
	run<T>(work: () => Promise<T>, caller: Context): Promise<T> {
		const before = this.#tail;
		const settled = Promise.withResolvers<void>();
		this.#tail = settled.promise;
		const result = (async () => {
			try {
				await before;
				caller.abortSignal?.throwIfAborted();
				return await work();
			} finally {
				settled.resolve();
			}
		})();
		// A caller that stopped waiting leaves the result to nobody.
		result.catch(() => {});
		return awaitWithContext(result, caller);
	}
}

/** When the checks are due after a run at `lastRunAt`: now when none ran since this server started, else a day after. */
function dueAt(lastRunAt: EpochMs): EpochMs {
	return lastRunAt < STARTED ? epochNow() : ((lastRunAt + DAY) as EpochMs);
}

/** Whether the live reconcile works on `source`: an owner's admitted source whose case needs work, nothing pending. */
function needsWork(source: ListedSource): boolean {
	return (
		source.layer !== "admin" &&
		source.admitted &&
		source.case !== "current" &&
		source.pending === null &&
		source.state.kind !== "failed"
	);
}

/**
 * The names of the chosen plugins (a manifest read) under each top folder: a source's under its link (a source's link
 * name is never a name `Object.prototype` has).
 */
function pluginsByRepository(plugins: readonly PluginRow[]): { [top: string]: PluginName[] } {
	const grouped = new Map<string, PluginName[]>();
	for (const { plugin, verdict, manifest } of plugins) {
		if (verdict.kind !== "chosen" || manifest === null) continue;
		const slash = plugin.indexOf("/");
		const top = slash === -1 ? plugin : plugin.slice(0, slash);
		const names = grouped.get(top);
		if (names === undefined) grouped.set(top, [manifest.name]);
		else names.push(manifest.name);
	}
	// Own properties, also for a top folder named like one of `Object.prototype`'s.
	return Object.fromEntries(grouped);
}

/** `source` as the owner's row: its plugins (`plugins`, under its link), its step, its update while it judged what is listed now. */
function rowOf(
	source: ListedSource,
	plugins: readonly PluginName[],
	steps: ReadonlyMap<PluginSourceKey, Step>,
	checked: ReadonlyMap<PluginSourceKey, SourceUpdateRow>,
): SourceRow {
	const step = steps.get(source.source);
	const update = shownUpdate(source, checked);
	return {
		source: source.source,
		label: source.label,
		listing: { layer: source.layer, file: source.listedIn, shadows: [...source.shadows] },
		pinned: source.pinned,
		running: source.running,
		wanted:
			source.wanted !== null && (source.running === null || !sameArtifact(source.wanted, source.running))
				? source.wanted
				: null,
		repository: source.repository,
		plugins: [...plugins],
		boundary: [...source.boundary],
		state: stateOf(source, step),
		update: update === undefined ? null : { checkedAt: update.checkedAt, result: update.result },
	};
}

/** How `source` stands on its row: a step under way, then a pending change, a refusal, then the base's state. */
function stateOf(source: ListedSource, step: Step | undefined): SourceState {
	if (step !== undefined) return { kind: "working", step };
	if (source.pending !== null) return { kind: "pending", pending: source.pending.kind, why: source.pending.why };
	if (!source.admitted) return { kind: "refused", why: "Not allowed by device policy" };
	const state = source.state;
	switch (state.kind) {
		case "failed":
			return { kind: "failed", why: state.why, at: state.at };
		case "needs_pi_roam":
			return { kind: "needs_pi_roam", range: state.range, runs: state.runs };
		default:
			return state;
	}
}

/** `source`'s last check while it judged what is listed now (its running artifact, request and revision). */
function shownUpdate(
	source: ListedSource,
	checked: ReadonlyMap<PluginSourceKey, SourceUpdateRow>,
): SourceUpdateRow | undefined {
	const update = checked.get(source.source);
	if (update === undefined || source.running === null) return undefined;
	const current =
		update.request === source.request &&
		update.revision === source.revision &&
		sameArtifact(update.against, source.running);
	return current ? update : undefined;
}

/** Whether two artifacts are the same thing installed, field by field. */
function sameArtifact(a: Artifact, b: Artifact): boolean {
	switch (a.kind) {
		case "npm":
			return b.kind === "npm" && a.name === b.name && a.version === b.version;
		case "git":
			return b.kind === "git" && a.url === b.url && a.commit === b.commit && sameRef(a.ref, b.ref);
		case "dir":
			return b.kind === "dir" && a.path === b.path;
	}
}

/** Whether two git artifacts' refs are the same: their kinds, and a branch's or tag's name. */
function sameRef(a: Extract<Artifact, { kind: "git" }>["ref"], b: Extract<Artifact, { kind: "git" }>["ref"]): boolean {
	if (a.kind === "branch" || a.kind === "tag") return b.kind === a.kind && b.name === a.name;
	return b.kind === a.kind;
}

/** The preview of `staged`, its ticket `ticket`: each plugin's requirements as on, off or missing now. */
function previewOf(ticket: string, staged: Staged, plugins: readonly PluginRow[]): SourcePreview {
	const chosen = new Map(
		plugins.flatMap((row) =>
			row.verdict.kind === "chosen" && row.manifest !== null ? [[row.manifest.name, row] as const] : [],
		),
	);
	const requirement = (name: PluginName): PreviewPlugin["requires"][number] => {
		const row = chosen.get(name);
		return { name, state: row === undefined ? "missing" : switchedOff(row.switch) ? "off" : "on" };
	};
	return {
		kind: "ready",
		ticket,
		source: staged.source,
		label: staged.label,
		artifact: staged.artifact,
		pinned: staged.pinned,
		plugins: staged.plugins.map(({ manifest, requires }) => ({
			name: manifest.name,
			title: manifest.title,
			description: manifest.description,
			version: manifest.version,
			requires: requires.map(requirement),
		})),
		offered: [...staged.offered],
		warnings: [...staged.warnings],
	};
}

/** An install's answer from its submission. */
function installAnswer(staged: Staged, submitted: Submitted): InstallAnswer {
	const change = submitted.changes[0];
	if (change === undefined) return { kind: "failed", why: `${staged.label}: nothing was submitted` };
	if (change.outcome.kind === "refused" || change.outcome.kind === "failed") {
		return { kind: change.outcome.kind, why: change.outcome.why };
	}
	return {
		kind: "installed",
		source: staged.source,
		label: staged.label,
		outcome: change.outcome,
		plugins: staged.plugins.map(({ manifest }) => manifest.name),
		rollout: submitted.rollout,
		switched: null,
		restartNeeded: submitted.restartNeeded,
	};
}

/** A staging that refused or failed, as a submission's answer for `source` (nothing committed). */
function notStaged(
	source: ListedSource,
	result: { readonly kind: "refused" | "failed"; readonly why: string },
): Submitted {
	return {
		changes: [{ source: source.source, label: source.label, outcome: result }],
		rollout: { kind: "none" },
		restartNeeded: false,
	};
}

/** What an update, a removal or a retry answers. */
function changedOf(submitted: Submitted, neededBy: SourcesChanged["neededBy"]): SourcesChanged {
	return {
		kind: "changed",
		sources: submitted.changes.map(({ source, label, outcome }) => ({ source, label, outcome })),
		neededBy,
		rollout: submitted.rollout,
		restartNeeded: submitted.restartNeeded,
	};
}

/** The chosen plugins requiring one of `source`'s plugins (what its removal leaves without it): prompts only. */
function neededByOf(source: ListedSource, plugins: readonly PluginRow[]): SourcesChanged["neededBy"] {
	const ours = new Set(
		plugins.flatMap(({ plugin, manifest }) =>
			manifest !== null && (plugin === source.repository || plugin.startsWith(`${source.repository}/`))
				? [manifest.name]
				: [],
		),
	);
	return plugins.flatMap(({ verdict, manifest }) =>
		verdict.kind === "chosen" && manifest !== null && !ours.has(manifest.name)
			? manifest.requires.filter((name) => ours.has(name)).map((requires) => ({ plugin: manifest.name, requires }))
			: [],
	);
}
