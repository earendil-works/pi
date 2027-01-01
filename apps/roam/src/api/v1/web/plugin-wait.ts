// When a page says in plain words that a place can't show what another plugin gives (a hold with `required`, `useRegistryHold`),
// instead of loading for good: the plugin serves another version, isn't installed, or is off. Chord lets such a hold
// wait: what it waits for may come any moment, and mostly does, as the server takes a plugin's new code before the pages
// get theirs (an apply), and a page from before a restart is there until it loaded again. So a page says it only once
// nothing that could still bring it is under way: the server settled (`PluginRollout`), this page connected and its
// scripts current (`PageScripts`), and `PLUGIN_GRACE_MS` after the last of these. One watch per page host, started by
// the first place that waits so and kept for the page's life; a page without one asks nothing.

import { hostLanguage } from "@earendil-works/chord";
import { PluginRollout } from "../../../plugin-rollout.ts";
import { Me } from "../../../things/me.ts";
import { messages } from "../../../things/messages.ts";
import { OffPlugins, PluginInfo, type PluginInfoRow } from "../../../things/plugin-info.ts";
import { PluginTexts, wordsIn } from "../../../things/plugin-texts.ts";
import {
	BACKGROUND_CONTEXT,
	type ChordError,
	type Host,
	isChordError,
	type MessageData,
	type NativeWatchable,
	type PluginName,
	type Principal,
	type RefState,
} from "../index.ts";
import { type PageScripts, pageScriptsOf } from "./page-scripts.ts";

/** How long a page still waits once all is settled: what the server sent last is taken in, a provider's object started. */
export const PLUGIN_GRACE_MS = 10_000;

/** How a place waits for another plugin. */
export type PluginWaitOptions = {
	/**
	 * The place can't do without the plugin: once it isn't coming, the hold is `failed` with words for the person. Left
	 * out, the hold loads on.
	 */
	readonly required?: boolean;
};

/** One page's watch of what its places wait for (see the file's head). */
export class PluginWait<P extends Principal = Principal> {
	readonly #host: Host<P>;
	readonly #scripts: PageScripts;
	/** The places waiting for each plugin's, by plugin. */
	readonly #places = new Map<PluginName, Set<() => void>>();
	/** What the server says of each plugin asked for: `null` for none of that name, `undefined` until it answered. */
	readonly #plugins = new Map<PluginName, PluginInfoRow | null | undefined>();
	/** The plugins that are off, and whether this person is an owner: `undefined` until the server answered. */
	#off: readonly PluginName[] | undefined;
	#owner: boolean | undefined;
	#started = false;
	/** Whether the server says all is settled, and each plugin's code current, over the link that stands now. */
	#settled = false;
	#current = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** Whether nothing is under way any more, so what still waits is told; a version only where `#current` held too. */
	#over = false;
	#versionsOver = false;

	constructor(host: Host<P>, scripts: PageScripts) {
		this.#host = host;
		this.#scripts = scripts;
	}

	/** Calls `changed` whenever what `said` answers of `name`'s plugin changes, until the returned call. */
	follow(name: string, changed: () => void): () => void {
		const plugin = pluginOf(name);
		// A listener of its own: two places may give the same function.
		const place = () => changed();
		const places = this.#places.get(plugin) ?? new Set();
		this.#places.set(plugin, places.add(place));
		this.#start();
		if (!this.#plugins.has(plugin)) this.#ask(plugin);
		return () => places.delete(place);
	}

	/**
	 * What to tell a person of a place waiting for `name` (a contract, a registry) with `error`: undefined while it may
	 * still come, and for a wait no plugin's version, absence or switch explains.
	 */
	said(name: string, error: ChordError): MessageData | undefined {
		const plugin = pluginOf(name);
		const info = this.#plugins.get(plugin);
		if (!this.#over || info === undefined || this.#off === undefined || this.#owner === undefined) return undefined;
		// Before the error: a hold that met another version keeps saying so once the plugin went, or was turned off.
		if (info === null) {
			// Pi Roam's own are there or off; a name of its own that is no plugin's (`pi.session-access`) tells nothing.
			const own = plugin === "pi" || plugin.startsWith("pi.");
			return own ? undefined : messages.message("pluginMissing", plugin, this.#owner);
		}
		const title = this.#titleOf(info);
		if (this.#off.includes(plugin)) return messages.message("pluginOff", title, this.#owner);
		if (!this.#versionsOver) return undefined;
		if (error.code === "contract_mismatch")
			return messages.message("versionNeeded", title, info.version, this.#owner);
		return error.code === "unavailable" && error.reason === "version"
			? messages.message("versionNeededWithin", title, this.#owner)
			: undefined;
	}

	/** Follows what every answer needs, once. */
	#start(): void {
		if (this.#started) return;
		this.#started = true;
		this.#scripts.subscribe(() => this.#look());
		const rollout = this.#host.hold(PluginRollout, {}, BACKGROUND_CONTEXT);
		followed([rollout.state, rollout.settled, rollout.current], () => {
			// Loading again from the link's loss on: what was said before it counts for nothing.
			const live = rollout.state.value.kind === "live";
			this.#settled = live && rollout.settled.value;
			const current = live && rollout.current.value;
			// Current again, by an apply as a rule: the wait starts anew, as what it brings is still on its way.
			if (current && !this.#current) this.#stop();
			this.#current = current;
			this.#look();
		});
		const off = this.#host.hold(OffPlugins, {}, BACKGROUND_CONTEXT);
		followed([off.state, off.names], () => {
			if (off.state.value.kind !== "live" || off.names.value === this.#off) return;
			this.#off = off.names.value;
			if (this.#over) this.#tell();
		});
		const me = this.#host.hold(Me, {}, BACKGROUND_CONTEXT);
		followed([me.state, me.me], () => {
			if (me.state.value.kind !== "live") return;
			const owner = me.me.value.kind === "person" && me.me.value.owner;
			if (owner === this.#owner) return;
			this.#owner = owner;
			if (this.#over) this.#tell();
		});
	}

	/** Follows what the server says of `plugin`. */
	#ask(plugin: PluginName): void {
		this.#plugins.set(plugin, undefined);
		const ref = this.#host.hold(PluginInfo, { name: plugin }, BACKGROUND_CONTEXT);
		followed([ref.state, ref.info], () => {
			if (ref.state.value.kind !== "live" || ref.info.value === this.#plugins.get(plugin)) return;
			this.#plugins.set(plugin, ref.info.value);
			if (this.#over) this.#tell(plugin);
		});
	}

	/** Starts the last wait once all is settled; anything under way ends it, and takes back what was said. */
	#look(): void {
		const settled = this.#settled && !this.#scripts.behind();
		if (!settled) this.#stop();
		const over = this.#over && settled;
		const versionsOver = this.#versionsOver && over && this.#current;
		if (over !== this.#over || versionsOver !== this.#versionsOver) this.#turn(over, versionsOver);
		if (!settled || this.#timer !== undefined || (over && versionsOver === this.#current)) return;
		this.#timer = setTimeout(() => {
			this.#timer = undefined;
			this.#turn(true, this.#current);
		}, PLUGIN_GRACE_MS);
	}

	#stop(): void {
		clearTimeout(this.#timer);
		this.#timer = undefined;
	}

	#turn(over: boolean, versionsOver: boolean): void {
		this.#over = over;
		this.#versionsOver = versionsOver;
		this.#tell();
	}

	/** Tells the places waiting for `plugin`'s, every one without it. */
	#tell(plugin?: PluginName): void {
		const told = plugin === undefined ? [...this.#places.values()] : [this.#places.get(plugin) ?? NO_PLACES];
		for (const places of told) for (const place of [...places]) place();
	}

	/** `info`'s title in the page's language. */
	#titleOf({ name, title }: PluginInfoRow): string {
		const texts = this.#host.usableRegistry(PluginTexts)?.value;
		return wordsIn(texts, hostLanguage(this.#host).read()?.locale)(name).title ?? title;
	}
}

const NO_PLACES: ReadonlySet<() => void> = new Set();

/** Calls `take` with each of `members` followed, now and at every change of one, for the page's life. */
function followed(members: readonly NativeWatchable<unknown>[], take: () => void): void {
	for (const member of members)
		void member
			.watch(BACKGROUND_CONTEXT)
			.then((handle) => {
				take();
				handle.start(async () => take());
			})
			// The page's host closed: nobody reads it any more.
			.catch(() => {});
}

/** Each page host's watch. */
const WAITS = new WeakMap<object, PluginWait>();

/** `host`'s watch, made at its first use. */
export function pluginWaitOf<P extends Principal>(host: Host<P>): PluginWait {
	let wait = WAITS.get(host);
	if (wait === undefined) {
		// The watch holds and calls as the page, whoever that is.
		wait = new PluginWait(host as unknown as Host<Principal>, pageScriptsOf(host));
		WAITS.set(host, wait);
	}
	return wait;
}

/** What a hold in `state` waits for, as its error; undefined for one that waits for nothing. */
export function waitedFor(state: RefState): ChordError | undefined {
	return state.kind === "failed" && state.cause.kind === "waiting" && isChordError(state.cause.error)
		? state.cause.error
		: undefined;
}

/** The plugin a contract or registry is of: `plugin(...)` makes every name `<plugin>.<short>`. */
function pluginOf(name: string): PluginName {
	return name.slice(0, name.lastIndexOf(".")) as PluginName;
}
