// The access rules other plugins ask (`MachineRules` of the environments plugin, `PlaceRules` of the files plugin), on
// Pi Roam's real server with the rule's plugin reloaded under the plugins that ask: each asks the running rule anew at
// each call, so an answer given before a reload allows nothing after it; while the rule is reloaded a caller it refuses
// is never let in; and with no plugin serving the rule the call fails, or waits for one (up to the host's
// `readyTimeout`, Chord's own tests), let in by nothing. Asked through Files, the terminals (a person's and the
// agents'), the reviews (with Use, and with Read by the place's folders) and the facts about plugins. The rules' own
// cases: `plugins/environments/test/machine-rules.test.ts`, `plugins/files/test`.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, describe, it, mock } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FacetHost,
	forbidden,
	type Host,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { messages } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { PluginFacts } from "@earendil-works/pi-roam/v1/server/control";
import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import { PlaceRules } from "@earendil-works/pi-roam/v1/server/files";
import { ids, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { eventually } from "../../../test/until.ts";
import { Terminals, TerminalTools } from "../own.ts";
import { access, closeServer, leave, sessionOn, someone, terminalsServer, type World } from "./server-world.ts";

/** Every host's loads, so a case reloads the server's with one plugin changed. */
const prototype = Object.getPrototypeOf(createHost<PiRoamPrincipal>({ onError: () => {} })) as Host<PiRoamPrincipal>;
const loads = mock.method(prototype, "load");

let server: TestServer;
let w: World;
/** A person with Read alone on This device in the session. */
let reader: World["owner"];

before(async () => {
	server = await terminalsServer();
	w = await sessionOn(server);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: w.dir });
	git("init", "-q", "-b", "main");
	reader = await someone(w, "Rea");
	await access(w, reader, "read");
});

after(async () => {
	await leave(w);
	await closeServer(server);
});

/** A rule served in place of its plugin's own: another one, or none (`undefined`: as with the plugin off). */
type Instead = { readonly registry: { readonly name: string }; readonly value: object | undefined };

/** The plugin serving each rule, by its folder. */
const PROVIDERS: Readonly<Record<string, string>> = { [MachineRules.name]: "environments", [PlaceRules.name]: "files" };

/**
 * Reloads the plugin that serves `rule` with `value` in its rule's place (`OWN`: its own), and that plugin alone: those
 * that ask it keep their facets, so their objects live on.
 */
async function reload(rule: Instead["registry"], value: Instead["value"] | typeof OWN): Promise<void> {
	const facets = loads.mock.calls.filter((call) => call.this === server.host).at(-1)!.arguments[0];
	let changed = 0;
	const next = facets.map((plugin) => {
		if (!plugin.name.endsWith(`/${PROVIDERS[rule.name]}`) && plugin.name !== PROVIDERS[rule.name]) return plugin;
		changed++;
		const facet = defineFacet((host: FacetHost<PiRoamPrincipal>, self) =>
			plugin.facet.setup(value === OWN ? host : serving(host, { registry: rule, value }), self),
		);
		return { ...plugin, facet };
	});
	assert.equal(changed, 1, "the rule's plugin");
	const report = await server.host.reload(next, context);
	assert.deepEqual(report.failed, []);
}

/** A rule's own plugin's functions. */
const OWN = Symbol("own");

/** `host` with what a facet serves as `instead.registry` replaced. */
function serving(host: FacetHost<PiRoamPrincipal>, { registry, value }: Instead): FacetHost<PiRoamPrincipal> {
	return new Proxy(host, {
		get: (of, name) => {
			// The host's own members, `serve` seen first: a pass-through no type expresses.
			const member = Reflect.get(of, name, of) as unknown;
			if (name !== "serve") return typeof member === "function" ? member.bind(of) : member;
			return (token: { readonly name: string }, ...rest: readonly unknown[]) => {
				if (token.name !== registry.name) return (member as (...args: unknown[]) => void).call(of, token, ...rest);
				if (value !== undefined) (member as (...args: unknown[]) => void).call(of, token, { compose: () => value });
			};
		},
	});
}

/** What the machine rule says to everyone here: no. */
const NO = { kind: "none", denial: { text: "test: nobody", message: messages.message("noUse") } } as const;

/** The machine rule refusing everyone. */
const NOBODY: MachineRules = {
	decide: async () => NO,
	decideIn: () => NO,
	check: async () => {
		throw forbidden(NO.denial.text);
	},
	requirements: () => [],
};

/** The places' rule giving no folder. */
const NOWHERE: PlaceRules = {
	reach: async () => ({ kind: "read", folders: [] }),
	realPath: async () => {
		throw forbidden("test: nowhere");
	},
	inside: () => false,
	outside: () => forbidden("test: nowhere"),
};

/** Runs `fn` on the server as `who`. */
const held = <T>(who: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	server.host.root(fn, context, { principal: who });

const at = () => ({ machine: w.device, folder: ids.folder(w.dir) });
let opened = 0;

/** The objects of the plugins that ask, held from before the first reload to the end of a case. */
type Held = {
	readonly terminals: Reference<typeof Terminals>;
	readonly tools: Reference<typeof TerminalTools>;
	readonly reviews: Reference<typeof Vcs>;
	readonly asReader: Reference<typeof Vcs>;
	readonly ctx: {
		readonly owner: Ctx<PiRoamPrincipal>;
		readonly agents: Ctx<PiRoamPrincipal>;
		readonly reader: Ctx<PiRoamPrincipal>;
	};
};

/** Runs `fn` with the objects that ask held all the while. */
function holding(fn: (all: Held) => Promise<void>): Promise<void> {
	const { session } = w;
	return held(w.owner, async (owner) =>
		held({ kind: "worker", session }, async (agents) =>
			held(reader, async (reads) =>
				fn({
					terminals: await owner.get(Terminals, { session }),
					tools: await agents.get(TerminalTools, { session }),
					reviews: await owner.get(Vcs, { session }),
					asReader: await reads.get(Vcs, { session }),
					ctx: { owner, agents, reader: reads },
				}),
			),
		),
	);
}

/** A call that asks a rule: it answers once it was let in. */
type Calls = Readonly<Record<string, (all: Held, signal: AbortSignal) => Promise<unknown>>>;

/** The calls that ask the machine rule, on objects held through every reload but Files, which the rule itself admits. */
const MACHINE_CALLS: Calls = {
	"Files, a person": (_all, signal) =>
		held(w.owner, async (ctx) =>
			(await ctx.get(Files, { workspace: w.pi, machine: w.device })).info(
				{ path: w.dir },
				withAbortSignal(signal, ctx),
			),
		),
	"a terminal, a person": ({ terminals, ctx }, signal) =>
		terminals.open({ at: at(), size: { cols: 80, rows: 24 } }, withAbortSignal(signal, ctx.owner)),
	"a terminal, the agents": ({ tools, ctx }, signal) =>
		tools.open({ key: `open-${++opened}`, location: at() }, withAbortSignal(signal, ctx.agents)),
	"the reviews, a person": ({ reviews, ctx }, signal) =>
		reviews.stack({ at: at() }, withAbortSignal(signal, ctx.owner)),
	"applying plugins, the agents": () =>
		server.host.root(async (ctx) => {
			const facts = await ctx.registry(PluginFacts);
			if (!(await facts.value.agentsHoldWork(w.session, ctx))) throw forbidden("no Work");
		}, context),
};

/** The calls that ask the places' rule. */
const PLACE_CALLS: Calls = {
	"the reviews, Read alone": ({ asReader, ctx }, signal) =>
		asReader.stack({ at: at() }, withAbortSignal(signal, ctx.reader)),
};

/** What came of each of `calls`: let in, or refused. */
async function outcomes(calls: Calls, all: Held): Promise<Readonly<Record<string, string>>> {
	const each = Object.entries(calls).map(async ([name, call]) => {
		try {
			await call(all, AbortSignal.timeout(60_000));
			return [name, "in"];
		} catch (error) {
			return [name, isChordError(error) && error.code === "forbidden" ? "refused" : String(error)];
		}
	});
	return Object.fromEntries(await Promise.all(each));
}

/** Every one of `calls` with the same `outcome`. */
const every = (calls: Calls, outcome: string) => Object.fromEntries(Object.keys(calls).map((name) => [name, outcome]));

/** Every one of `calls` is let in, once a machine reached through a plugin reloaded right before is there again. */
async function letIn(calls: Calls, all: Held): Promise<void> {
	const found = await eventually(
		() => outcomes(calls, all),
		(each) => Object.values(each).every((outcome) => !outcome.includes("can't be reached")),
	);
	assert.deepEqual(found, every(calls, "in"));
}

const CASES = [
	{ rule: "the machine rule", registry: MachineRules, calls: MACHINE_CALLS, refusing: NOBODY },
	{ rule: "the rule of a place's folders", registry: PlaceRules, calls: PLACE_CALLS, refusing: NOWHERE },
] as const;

for (const { rule, registry, calls, refusing } of CASES) {
	describe(rule, () => {
		it("is asked anew at each call of an object held all the while: in, refused by the next one, and in again", () =>
			holding(async (all) => {
				await reload(registry, OWN);
				await letIn(calls, all);
				await reload(registry, refusing);
				assert.deepEqual(await outcomes(calls, all), every(calls, "refused"));
				await reload(registry, OWN);
				await letIn(calls, all);
			}));

		it("lets in nobody it refuses while its plugin is reloaded", () =>
			holding(async (all) => {
				await reload(registry, refusing);
				let reloading = true;
				const asked = (async () => {
					const found: Readonly<Record<string, string>>[] = [];
					while (reloading) {
						found.push(await outcomes(calls, all));
						// A refusal takes no turn of the event loop: one for the reload.
						await new Promise((turned) => setImmediate(turned));
					}
					return found;
				})();
				for (let round = 0; round < 3; round++) await reload(registry, refusing);
				reloading = false;
				const found = await asked;
				assert.ok(found.length > 0);
				for (const each of found) assert.deepEqual(each, every(calls, "refused"));
				await reload(registry, OWN);
			}));

		it("lets nobody in with its plugin off: a call fails, or waits and is answered by the rule that comes", () =>
			holding(async (all) => {
				await reload(registry, OWN);
				await letIn(calls, all);
				await reload(registry, undefined);
				const asked = outcomes(calls, all);
				await new Promise((waited) => setTimeout(waited, 1_000));
				await reload(registry, refusing);
				assert.deepEqual(
					Object.entries(await asked).filter(([, outcome]) => outcome === "in"),
					[],
				);
				await reload(registry, OWN);
				await letIn(calls, all);
			}));
	});
}
