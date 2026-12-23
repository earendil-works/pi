// The page's reporter's filter (`src/web/quiet-reports.ts`) over an `OffPlugins` of the case's own, on two real hosts linked in memory: a report about an excluded
// plugin's registry or type made before the names are known is held, then dropped once they come, one about another
// plugin reported then; once known, each is judged at once; from the link's loss they are held again until the names
// come anew; every other report goes on at once; a hold that ended reports what it held.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	ChordError,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type HostError,
	memoryLinkPair,
	OffPlugins,
	type PiRoamPrincipal,
	type PluginName,
	Server,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { callerKey } from "../src/app.ts";
import { QuietReports } from "../src/web/quiet-reports.ts";
import { eventually } from "./until.ts";

/** A registry of `plugin` no plugin serves, reported. */
const undeclared = (plugin: string): { readonly kind: "host"; readonly error: HostError } => ({
	kind: "host",
	error: { kind: "registry_undeclared", registry: `${plugin}.cards`, plugins: ["pins"] },
});

/** A wait for `type` unbound for long, reported. */
const unbound = (type: string): { readonly kind: "host"; readonly error: HostError } => ({
	kind: "host",
	error: {
		kind: "unbound_long",
		waitingFor: type,
		error: new ChordError({ code: "unavailable", reason: "undeclared", message: "not served here" }),
		since: 0,
	},
});

describe("the page's reports about plugins turned off", () => {
	const hosts: Host<PiRoamPrincipal>[] = [];
	afterEach(async () => {
		for (const host of hosts.splice(0)) await host.close(context);
	});

	/** A page's host on a server whose `OffPlugins` names `off` (settable), and the filter over it with what it reported. */
	async function started(off: readonly PluginName[]) {
		const errors = (error: unknown) => assert.fail(String(error));
		const server = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			onError: errors,
		});
		const anna: PiRoamPrincipal = { kind: "person", person: ids.person("anna"), name: "Anna" };
		const host = createHost<PiRoamPrincipal>({ principal: anna, principalKey: callerKey, onError: errors });
		hosts.push(host, server);
		let names!: Writable<PluginName[]>;
		const facet = defineFacet((on) =>
			on.serve(
				OffPlugins,
				(_params, _principal, _admitted, self) => {
					names = self.writable([...off]);
					return { names: self.derive([names], ([now]) => now) };
				},
				{ admit: () => constant(allow({})) },
			),
		);
		await server.load([{ name: "test.off-plugins", facet }], context);
		await host.load([], context);
		const [up, down] = memoryLinkPair();
		host.connect(up, { principal: { kind: "server" }, trusted: true }, context);
		server.accept(down, { principal: anna, trusted: true }, context);
		const reported: string[] = [];
		const quiet = new QuietReports((error) =>
			reported.push(error.kind === "host" ? `${error.error.kind} ${waitedOn(error.error)}` : error.kind),
		);
		return { set: (now: PluginName[]) => names.set(now), quiet, reported, host };
	}

	/** Waits until as many reports are in as `wanted` has, then compares them. */
	async function reports(reported: readonly string[], wanted: readonly string[], why?: string): Promise<void> {
		await eventually(
			() => reported.length,
			(count) => count >= wanted.length,
		);
		assert.deepEqual(reported, wanted, why);
	}

	it("holds a report until the names come, then drops one about a plugin turned off and reports the rest", async () => {
		const { quiet, reported, host } = await started([ids.plugin("acme.board")]);
		quiet.error(undeclared("acme.board"));
		quiet.error(undeclared("acme.polls"));
		quiet.error({ kind: "update_failed", error: new Error("x") });
		assert.deepEqual(reported, ["update_failed"], "every other report at once, the two held");
		quiet.started(host);
		await reports(
			reported,
			["update_failed", "registry_undeclared acme.polls.cards"],
			"the plugin's turned off dropped as the names came",
		);
		quiet.error(undeclared("acme.board"));
		quiet.error(unbound("acme.board.Card"));
		quiet.error(unbound("acme.polls.Vote"));
		assert.deepEqual(
			reported,
			["update_failed", "registry_undeclared acme.polls.cards", "unbound_long acme.polls.Vote"],
			"once known, judged at once: a wait for the excluded plugin's type dropped too, another plugin's reported",
		);
	});

	it("holds again from the link's loss until the names come anew", async () => {
		const { set, quiet, reported, host } = await started([]);
		quiet.started(host);
		quiet.error(undeclared("acme.board"));
		await reports(reported, ["registry_undeclared acme.board.cards"]);
		quiet.connection("waiting");
		quiet.error(undeclared("acme.board"));
		quiet.error(undeclared("acme.polls"));
		assert.equal(reported.length, 1, "held while the link is down");
		set([ids.plugin("acme.board")]);
		await reports(
			reported,
			["registry_undeclared acme.board.cards", "registry_undeclared acme.polls.cards"],
			"judged by the new names: the board's dropped, the polls' reported",
		);
	});
});

/** What a judged report is about: its registry, or what it waits for. */
function waitedOn(error: HostError): string {
	return error.kind === "registry_undeclared" ? error.registry : error.kind === "unbound_long" ? error.waitingFor : "";
}
