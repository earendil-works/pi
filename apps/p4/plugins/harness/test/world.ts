// A harness on a test worker (testing.md, "A plugin's tests"): the harness plugin's worker facet, built as a session's
// worker builds it, beside the things plugin's worker facet and a fixture that stands in for the sessions plugin (the
// holding and the session's settings, set by the test) and a login (a kind whose part gives a faux provider). Built-in
// plugins' tests run their parts in the real harness with it until ERNDL-1331 brings `testHarness` to `/v1/testing`.

import { fileURLToPath } from "node:url";
import {
	type Context,
	contribute,
	defineFacet,
	defineThing,
	obj,
	type P4Principal,
	type PluginFacet,
	type ThingKind,
	until,
	type Writable,
} from "@earendil-works/p4/v1";
import { type TestedPlugin, testPlugin } from "@earendil-works/p4/v1/testing";
import {
	fauxProvider,
	type HarnessPart,
	type HarnessSession,
	type HeldThing,
	HeldThings,
	type Holding,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import thingsWorker from "../../things/worker.ts";

/** The harness plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The fixture login kind: its part gives one provider per held login (the test's faux one). */
export const LoginKind = defineThing("test.login", { version: 1, ticks: {}, input: obj({}) });

/** The fixture's faux provider: the login `login-1` gives it, under the provider id `faux~login-1`. */
export const FAUX = fauxProvider({ provider: "faux~login-1", models: [{ id: "m1", input: ["text", "image"] }] });

/** The model choice naming the faux provider's model. */
export const CHOICE = { login: "login-1", model: "m1", thinking: "off" } as const;

/** The held login of the fixture. */
export const LOGIN = { thing: "login-1" } as unknown as HeldThing;

/** A harness on a test worker, and what the test sets. */
export type HarnessWorld = {
	readonly tested: TestedPlugin<P4Principal>;
	/** Publishes `holding` as the holding's value (`undefined`: not ready). */
	hold(holding: Holding | undefined): void;
	/** Publishes the session's settings (`undefined`: not known yet). */
	settle(settings: SessionSettings | undefined): void;
	/** The open harness, once it is open. */
	harness(context: Context): Promise<OpenHarness>;
	close(context: Context): Promise<void>;
};

/** What a world starts with: more facets, and whether the fixture gives a holding and settings at all. */
export type WorldOptions = {
	readonly facets?: readonly PluginFacet<P4Principal>[];
	/** Without the sessions plugin's stand-in: nothing gives a holding or settings. */
	readonly session?: false;
	readonly holding?: Holding;
	readonly settings?: SessionSettings;
};

/** A holding of `things` by kind in workspace `w1`. */
export const holdingOf = (things: Record<string, readonly HeldThing[]>): Holding => ({
	workspace: "w1",
	things: new Map(Object.entries(things)),
});

/** Settings choosing `CHOICE` for new top-level conversations, working nowhere. */
export const SETTINGS: SessionSettings = { model: CHOICE, location: null, conversations: new Map() };

/** Starts the harness on test worker `s1` with the fixture. */
export async function harnessWorld(context: Context, options: WorldOptions = {}): Promise<HarnessWorld> {
	const writables: { holding?: Writable<Holding | undefined>; settings?: Writable<SessionSettings | undefined> } = {};
	const session = defineFacet((host, self) => {
		thingHarness(
			self,
			LoginKind,
			(things): HarnessPart => ({
				providers: things.map(({ thing }) => ({ thing, provider: FAUX.provider })),
			}),
		);
		if (options.session === false) return;
		contribute(host, "test.session", (object) => {
			writables.holding = object.writable(options.holding);
			writables.settings = object.writable(options.settings);
			object.contribute(HeldThings, writables.holding);
			object.contribute(SessionSettings, writables.settings);
		});
	});
	const tested = await testPlugin(
		ROOT,
		{
			kind: "worker",
			session: "s1",
			stubs: [
				{ name: "@earendil-works/p4-things", facet: thingsWorker },
				{ name: "test.session", facet: session },
				...(options.facets ?? []),
			],
		},
		context,
	);
	return {
		tested,
		hold: (holding) => writables.holding?.set(holding),
		settle: (settings) => writables.settings?.set(settings),
		harness: async (ctx) => {
			const harness = await tested.host.registry(SessionHarness, ctx);
			return (await until(harness, (value) => value !== undefined, ctx))!;
		},
		close: (ctx) => tested.close(ctx),
	};
}

/** The part functions a test kind's facet registers, for the facets the world loads. */
export function partFacet<K extends ThingKind>(
	name: string,
	Kind: K,
	part: (things: readonly HeldThing<K>[], session: HarnessSession) => HarnessPart,
): PluginFacet<P4Principal> {
	return { name, facet: defineFacet((_host, self) => thingHarness(self, Kind, part)) };
}
