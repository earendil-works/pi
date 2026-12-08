// The grantable model's cases from a seed: generating them, shrinking a failing one, and printing it.

import {
	type AcceptsSpec,
	type Case,
	type Decision,
	type Edit,
	KEYS,
	type KeyedCase,
	type Kind,
	keyedMembersAt,
	keyedNeed,
	membersAt,
	needOf,
	type PoolMember,
	poolOf,
	type Shape,
	type Step,
	type TickEdit,
	ticksAt,
	type Who,
} from "./case.ts";
import { contractsOf } from "./plugins.ts";
import { type Failure, run } from "./runner.ts";

/** A seeded generator of numbers in [0, 1) (mulberry32). */
export function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** How large generated cases get (the env's `GRANTABLE_MAX_*` for a long hunt). */
export type Limits = {
	readonly versions: number;
	readonly members: number;
	readonly edits: number;
	readonly holds: number;
};

/** The case of `seed`: a history of up to `limits.versions` versions over 3 to `limits.members` members, `count` steps. */
export function generate(seed: number, count: number, limits: Limits): Case {
	const rand = random(seed);
	const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
	const chance = (p: number) => rand() < p;
	const upTo = (n: number) => 1 + Math.floor(rand() * n);
	const shape = (): Shape => ({ a: pick([0, 1, 2]), r: pick([0, 1, 2]) });
	const pool: PoolMember[] = Array.from({ length: 2 + upTo(Math.max(1, limits.members - 2)) }, (_, index) => {
		const kind = pick<Kind>(["state", "event", "method"]);
		return { name: `${kind[0]}${index}`, kind, grantable: chance(0.5) };
	});
	const versions: Edit[][] = [
		pool.filter(() => chance(0.7)).map(({ name }) => ({ op: "add", member: name, shape: shape() })),
	];
	const total = upTo(limits.versions);
	const empty: KeyedCase = { members: [], versions: [] };
	while (versions.length < total) {
		const present = membersAt({ pool, versions, ticks: [], keyed: empty, steps: [] }, versions.length);
		const edits: Edit[] = [];
		for (let edit = 0; edit < upTo(limits.edits); edit++) {
			const { name, kind } = pick(pool);
			if (edits.some(({ member }) => member === name)) continue;
			const old = present.get(name);
			if (old === undefined) edits.push({ op: "add", member: name, shape: shape() });
			else if (chance(0.3)) edits.push({ op: "remove", member: name });
			else {
				const sides =
					kind === "method" ? pick<("a" | "r")[]>([["a"], ["r"], ["a", "r"]]) : (["a"] as ("a" | "r")[]);
				const next = shape();
				const changed = { a: sides.includes("a") ? next.a : old.a, r: sides.includes("r") ? next.r : old.r };
				edits.push({ op: "change", member: name, shape: changed, sides });
			}
		}
		versions.push(edits);
	}
	const keyedCase = generateKeyed(rand, limits);
	const ticks = generateTicks(rand, { pool, versions, ticks: [], keyed: keyedCase, steps: [] });
	const spec: Case = { pool, versions, ticks, keyed: keyedCase, steps: [] };
	const serve = (): Step => {
		// The newest version half the time: older consumers then meet their mappings.
		const version = chance(0.5) ? total : upTo(total);
		const accepted = Array.from({ length: version - 1 }, (_, index) => index + 1).filter(() => chance(0.8));
		const choices: Record<string, "refuse" | "call"> = {};
		for (const old of accepted) {
			for (const [member] of membersAt(spec, old)) {
				const need = needOf(spec, old, version, member).kind;
				if (need === "state-removed" || need === "event-changed" || need === "method-removed") {
					if (chance(0.2)) choices[`${old}:${member}`] = "refuse";
				} else if (need === "method-changed" && chance(0.3)) choices[`${old}:${member}`] = "call";
			}
		}
		return {
			kind: "serve",
			version,
			accepts: { versions: accepted, choices },
			slow: chance(0.3),
			busy: chance(0.25),
		};
	};
	const keyedTotal = keyedCase.versions.length;
	const keyedServe = (): Step => {
		const version = chance(0.5) ? keyedTotal : upTo(keyedTotal);
		const accepted = Array.from({ length: version - 1 }, (_, index) => index + 1).filter(() => chance(0.8));
		const choices: Record<string, "refuse" | "call"> = {};
		for (const old of accepted) {
			for (const member of keyedMembersAt(spec, old)) {
				const need = keyedNeed(spec, old, version, member);
				const refusable = member.startsWith("k") ? need === "changed" : need === "removed";
				if (refusable && chance(0.25)) choices[`${old}:${member}`] = "refuse";
			}
		}
		return { kind: "kserve", version, accepts: { versions: accepted, choices } };
	};
	// Every tick some version has: a provider's admission keeps those of its version.
	const names = [...new Set(versions.flatMap((_, index) => [...ticksAt(spec, index + 1).keys()]))];
	const decisions: Record<Who, Decision> = {
		server: { kind: "allow", granted: [] },
		owner: { kind: "allow", granted: [] },
	};
	const decide = (): Step => {
		const who = pick<Who>(["server", "owner"]);
		const roll = rand();
		let decision: Decision;
		if (roll < 0.55) {
			const granted = names.filter(() => chance(0.5)).sort(() => rand() - 0.5);
			decision = { kind: "allow", granted: chance(0.2) && granted.length > 0 ? [...granted, granted[0]!] : granted };
		} else if (roll < 0.85) {
			// Reason and message vary on their own: a changed message alone is a new decision (slice 15 §2).
			const [n, m] = [Math.floor(rand() * 2), Math.floor(rand() * 2)];
			decision = chance(0.5)
				? {
						kind: "deny",
						reason: `no access ${n}`,
						message: { namespace: "test", key: `denied.${m}`, params: [m] },
					}
				: { kind: "deny", reason: `no access ${n}` };
		} else {
			// The same decision again, its names in another order (slice 15 §1.2).
			const current = decisions[who];
			decision = current.kind === "allow" ? { kind: "allow", granted: [...current.granted].reverse() } : current;
		}
		decisions[who] = decision;
		return { kind: "decide", who, decision };
	};
	const steps: Step[] = [serve()];
	let served = true;
	let keyedServed = false;
	let linkUp = true;
	let nextId = 1;
	const alive: number[] = [];
	const keyedAlive: number[] = [];
	const stateMembers = pool.filter(({ kind }) => kind === "state").map(({ name }) => name);
	const keyedMembers = keyedCase.members.filter((member) => member.startsWith("k"));
	while (steps.length < count) {
		const options: [number, () => Step][] = [
			[
				alive.length < limits.holds ? 3 : 0,
				() => {
					const id = nextId++;
					alive.push(id);
					return { kind: "hold", id, version: upTo(total), at: pick(["local", "link"] as const) };
				},
			],
			[
				alive.length > 0 ? 1 : 0,
				() => ({ kind: "release", id: alive.splice(Math.floor(rand() * alive.length), 1)[0]! }),
			],
			[3, decide],
			[
				2,
				() => {
					served = true;
					return serve();
				},
			],
			[
				served ? 0.7 : 0,
				() => {
					served = false;
					return { kind: "remove" };
				},
			],
			[
				linkUp ? 0.5 : 2,
				() => {
					linkUp = !linkUp;
					return { kind: linkUp ? "reconnect" : "drop" };
				},
			],
			[
				stateMembers.length > 0 ? 1.5 : 0,
				() => ({ kind: "value", member: pick(stateMembers), value: `v${steps.length}` }),
			],
			[1.5, () => ({ kind: "emit" })],
			[1.5, () => ({ kind: "call" })],
			[0.5, () => ({ kind: "break", who: pick<Who>(["server", "owner"]) })],
			[alive.length > 0 ? 0.7 : 0, () => ({ kind: "retry", id: pick(alive) })],
			[
				1,
				() => {
					keyedServed = true;
					return keyedServe();
				},
			],
			[
				keyedServed ? 0.3 : 0,
				() => {
					keyedServed = false;
					return { kind: "kremove" };
				},
			],
			[
				keyedAlive.length < 3 ? 1 : 0,
				() => {
					const id = nextId++;
					keyedAlive.push(id);
					return { kind: "khold", id, version: upTo(keyedTotal) };
				},
			],
			[
				keyedAlive.length > 0 ? 0.4 : 0,
				() => ({ kind: "krelease", id: keyedAlive.splice(Math.floor(rand() * keyedAlive.length), 1)[0]! }),
			],
			[
				keyedMembers.length > 0 ? 1.5 : 0,
				() => ({ kind: "kput", member: pick(keyedMembers), key: pick(KEYS), value: `n${steps.length}` }),
			],
		];
		let roll = rand() * options.reduce((sum, [weight]) => sum + weight, 0);
		for (const [weight, make] of options) {
			roll -= weight;
			if (roll >= 0 || weight === 0) continue;
			steps.push(make());
			break;
		}
	}
	return { ...spec, steps };
}

/**
 * The tick edits of every version (D149): v1 adds ticks `t…` sharing the grantable members (each given by at least one,
 * a plain member by none) and one or two ticks of their own (`f…`, one maybe given by a tick); each later version gives
 * the grantable members it added and may rename, split, remove (when what it gives stays given) or change (move a
 * member to another tick) ticks, so whether a member is given never changes (D153 Q2).
 */
export function generateTicks(rand: () => number, spec: Case): TickEdit[][] {
	const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
	const chance = (p: number) => rand() < p;
	let fresh = 0;
	const name = (prefix: string) => `${prefix}${fresh++}`;
	const grantable = (member: string) => poolOf(spec, member).grantable;
	const ticks = new Map<string, Set<string>>();
	const given = (member: string) => [...ticks.values()].some((gives) => gives.has(member));
	const memberTicks = () => [...ticks.keys()].filter((tick) => tick.startsWith("t"));
	const all: TickEdit[][] = [];
	for (let version = 1; version <= spec.versions.length; version++) {
		const present = [...membersAt(spec, version).keys()];
		const edits: TickEdit[] = [];
		const set = (tick: string, op: "add" | "change") => {
			edits.push({ op, tick, gives: [...ticks.get(tick)!].sort() });
		};
		// A removed member leaves every tick's gives (as `evolve` does).
		for (const gives of ticks.values()) {
			for (const each of [...gives]) if (!ticks.has(each) && !present.includes(each)) gives.delete(each);
		}
		if (version === 1) {
			const members = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => name("t"));
			for (const tick of members) ticks.set(tick, new Set());
			for (const member of present.filter(grantable)) {
				ticks.get(pick(members))!.add(member);
				if (chance(0.3)) ticks.get(pick(members))!.add(member);
			}
			const own = chance(0.5) ? [name("f")] : [name("f"), name("f")];
			for (const tick of own) ticks.set(tick, new Set());
			// A tick may give a tick of its own: granting it grants both.
			if (chance(0.5)) ticks.get(members[0]!)!.add(own[0]!);
			for (const tick of [...own, ...members]) set(tick, "add");
			all.push(edits);
			continue;
		}
		for (const member of present.filter((each) => grantable(each) && !given(each))) {
			const targets = memberTicks();
			if (targets.length === 0 || chance(0.3)) {
				const tick = name("t");
				ticks.set(tick, new Set([member]));
				set(tick, "add");
			} else {
				const tick = pick(targets);
				ticks.get(tick)!.add(member);
				set(tick, "change");
			}
		}
		for (let edit = Math.floor(rand() * 3); edit > 0 && ticks.size > 0; edit--) {
			const tick = pick([...ticks.keys()]);
			const gives = ticks.get(tick)!;
			const members = [...gives].filter((each) => !ticks.has(each));
			const roll = rand();
			if (roll < 0.3) {
				const to = name(tick[0]!);
				ticks.delete(tick);
				ticks.set(to, gives);
				for (const other of ticks.values()) if (other.delete(tick)) other.add(to);
				edits.push({ op: "rename", tick, to });
			} else if (roll < 0.55 && tick.startsWith("t")) {
				const [a, b] = [name("t"), name("t")];
				const into: Record<string, string[]> = { [a]: [], [b]: [] };
				for (const each of gives) {
					const side = rand();
					if (side < 0.45 || side >= 0.9) into[a]!.push(each);
					if (side >= 0.45) into[b]!.push(each);
				}
				ticks.delete(tick);
				ticks.set(a, new Set(into[a]));
				ticks.set(b, new Set(into[b]));
				for (const other of ticks.values()) if (other.delete(tick)) other.add(a).add(b);
				edits.push({ op: "split", tick, into });
			} else if (roll < 0.75) {
				const stays = members.every((member) =>
					[...ticks].some(([other, list]) => other !== tick && list.has(member)),
				);
				if (!stays) continue;
				ticks.delete(tick);
				for (const other of ticks.values()) other.delete(tick);
				edits.push({ op: "remove", tick });
			} else {
				const targets = memberTicks().filter((other) => other !== tick);
				if (members.length === 0 || targets.length === 0) continue;
				const member = pick(members);
				const target = pick(targets);
				gives.delete(member);
				ticks.get(target)!.add(member);
				set(tick, "change");
				set(target, "change");
			}
		}
		all.push(edits);
	}
	return all;
}

/** The keyed contract's history: one or two keyed members and plain ones, up to `limits.versions` versions. */
export function generateKeyed(rand: () => number, limits: Limits): KeyedCase {
	const members = ["k0", "k1", "t0", "t1"].filter((_, index) => index === 0 || rand() < 0.6);
	const versions: Edit[][] = [
		members
			.filter((member) => member === "k0" || rand() < 0.7)
			.map((member) => ({ op: "add", member, shape: { a: 0, r: 0 } })),
	];
	const total = 1 + Math.floor(rand() * limits.versions);
	while (versions.length < total) {
		const present = new Set<string>();
		for (const edit of versions.flat()) {
			if (edit.op === "remove") present.delete(edit.member);
			else present.add(edit.member);
		}
		const member = members[Math.floor(rand() * members.length)]!;
		const op = !present.has(member) ? "add" : rand() < 0.3 ? "remove" : "change";
		versions.push([
			op === "remove"
				? { op, member }
				: op === "add"
					? { op, member, shape: { a: 0, r: 0 } }
					: { op, member, shape: { a: 0, r: 0 }, sides: ["a"] },
		]);
	}
	return { members, versions };
}

/** The smallest case found that fails in the same category, by dropping steps, members, versions and tick edits. */
export async function shrink(spec: Case, failure: Failure, seed: number): Promise<{ spec: Case; failure: Failure }> {
	let best = { spec, failure };
	const attempt = async (candidate: Case | undefined): Promise<boolean> => {
		if (candidate === undefined) return false;
		const found = await run(candidate, seed);
		if (found === undefined || found.category !== best.failure.category) return false;
		best = { spec: candidate, failure: found };
		return true;
	};
	for (let progress = true; progress; ) {
		progress = false;
		if (best.failure.step >= 0 && best.spec.steps.length > best.failure.step + 1)
			progress =
				(await attempt({ ...best.spec, steps: best.spec.steps.slice(0, best.failure.step + 1) })) || progress;
		for (let index = best.spec.steps.length - 1; index >= 0; index--) {
			if (index < best.spec.steps.length) progress = (await attempt(withoutStep(best.spec, index))) || progress;
		}
		for (const name of [...best.spec.pool.map(({ name }) => name), ...best.spec.keyed.members])
			progress = (await attempt(withoutMember(best.spec, name))) || progress;
		for (let version = best.spec.versions.length; version >= 2; version--) {
			if (version <= best.spec.versions.length)
				progress = (await attempt(withoutVersion(best.spec, version))) || progress;
		}
		for (const [version, edits] of best.spec.ticks.entries()) {
			for (let index = edits.length - 1; index >= 0; index--) {
				const ticks = best.spec.ticks.map((list, at) =>
					at === version ? list.filter((_, i) => i !== index) : list,
				);
				progress = (await attempt({ ...best.spec, ticks })) || progress;
			}
		}
	}
	return { spec: tidy(best.spec), failure: best.failure };
}

/** `spec` with only the accepted versions and choices its providers can use (what shrinking leaves over). */
export function tidy(spec: Case): Case {
	const steps = spec.steps.map((step): Step => {
		if (step.kind !== "serve") return step;
		const versions = step.accepts.versions.filter((version) => version < step.version);
		const choices: Record<string, "refuse" | "call"> = {};
		for (const [key, choice] of Object.entries(step.accepts.choices)) {
			const [version, member] = key.split(":") as [string, string];
			if (!versions.includes(Number(version)) || !spec.pool.some(({ name }) => name === member)) continue;
			const need = needOf(spec, Number(version), step.version, member).kind;
			const fits =
				choice === "call" ? need === "method-changed" : need.endsWith("removed") || need === "event-changed";
			if (fits) choices[key] = choice;
		}
		return { ...step, accepts: { versions, choices } };
	});
	return { ...spec, steps };
}

/** `spec` without step `index`; a hold's consumer goes with all its steps. */
export function withoutStep(spec: Case, index: number): Case {
	const step = spec.steps[index]!;
	if (step.kind === "hold" || step.kind === "khold")
		return { ...spec, steps: spec.steps.filter((other) => idOf(other) !== step.id) };
	return { ...spec, steps: spec.steps.filter((_, other) => other !== index) };
}

/** The consumer a step names, if any. */
export function idOf(step: Step): number | undefined {
	switch (step.kind) {
		case "hold":
		case "release":
		case "retry":
		case "khold":
		case "krelease":
			return step.id;
		default:
			return undefined;
	}
}

/** `spec` without member `name`: its edits, grants and value steps. */
export function withoutMember(spec: Case, name: string): Case {
	const steps = spec.steps.flatMap((step): Step[] => {
		if (step.kind === "value" || step.kind === "kput") return step.member === name ? [] : [step];
		if (step.kind === "decide" && step.decision.kind === "allow")
			return [{ ...step, decision: { kind: "allow", granted: step.decision.granted.filter((n) => n !== name) } }];
		return [step];
	});
	const ungiven = (gives: readonly string[]) => gives.filter((given) => given !== name);
	return {
		pool: spec.pool.filter((member) => member.name !== name),
		versions: spec.versions.map((edits) => edits.filter(({ member }) => member !== name)),
		ticks: spec.ticks.map((edits) =>
			edits.map((edit): TickEdit => {
				if (edit.op === "add" || edit.op === "change") return { ...edit, gives: ungiven(edit.gives) };
				if (edit.op !== "split") return edit;
				return { ...edit, into: Object.fromEntries(Object.entries(edit.into).map(([t, g]) => [t, ungiven(g)])) };
			}),
		),
		keyed: {
			members: spec.keyed.members.filter((member) => member !== name),
			versions: spec.keyed.versions.map((edits) => edits.filter(({ member }) => member !== name)),
		},
		steps,
	};
}

/** `spec` without version `version` (2 or later): its edits merged into nothing, later versions renumbered. */
export function withoutVersion(spec: Case, version: number): Case | undefined {
	const renumber = (v: number) => (v >= version ? v - 1 : v);
	const versions = spec.versions.filter((_, index) => index !== version - 1);
	const ticks = spec.ticks.filter((_, index) => index !== version - 1);
	const steps = spec.steps.map((step): Step => {
		if (step.kind === "hold") return { ...step, version: renumber(step.version) };
		if (step.kind !== "serve") return step;
		const choices: Record<string, "refuse" | "call"> = {};
		for (const [key, choice] of Object.entries(step.accepts.choices)) {
			const [v, member] = key.split(":");
			if (Number(v) !== version) choices[`${renumber(Number(v))}:${member}`] = choice;
		}
		const accepted = step.accepts.versions.filter((v) => v !== version).map(renumber);
		return { ...step, version: renumber(step.version), accepts: { versions: accepted, choices } };
	});
	// The edits of a dropped version must still apply to the versions after it: only drop one whose later edits fit.
	const candidate = { ...spec, versions, ticks, steps };
	try {
		contractsOf(candidate, "test.grantable-model.check");
	} catch {
		return undefined;
	}
	return candidate;
}

/** A case as a readable trace. */
export function describeCase(spec: Case): string {
	const shape = (kind: Kind, { a, r }: Shape) =>
		kind === "method" ? `(${SCHEMA_NAMES[a]}) => ${SCHEMA_NAMES[r]}` : SCHEMA_NAMES[a];
	const lines = [
		`members: ${spec.pool.map(({ name, kind, grantable: g }) => `${name} ${g ? "given " : ""}${kind}`).join(", ")}`,
	];
	for (const [index, edits] of spec.versions.entries()) {
		const text = edits.map((edit) => {
			const { kind } = poolOf(spec, edit.member);
			if (edit.op === "remove") return `-${edit.member}`;
			const sides = edit.op === "change" && kind === "method" ? ` [${edit.sides.join("")}]` : "";
			return `${edit.op === "add" ? "+" : "~"}${edit.member}: ${shape(kind, edit.shape)}${sides}`;
		});
		const ticks = (spec.ticks[index] ?? []).map((edit) => {
			if (edit.op === "add" || edit.op === "change")
				return `${edit.op === "add" ? "+" : "~"}${edit.tick}[${edit.gives}]`;
			if (edit.op === "remove") return `-${edit.tick}`;
			if (edit.op === "rename") return `${edit.tick}->${edit.to}`;
			return `${edit.tick}->${Object.entries(edit.into)
				.map(([tick, gives]) => `${tick}[${gives}]`)
				.join("+")}`;
		});
		lines.push(`v${index + 1}: ${[...text, ...ticks].join("; ")}`);
	}
	if (spec.keyed.members.length > 0) {
		lines.push(`keyed contract: ${spec.keyed.members.join(", ")} (k: keyed, t: plain state)`);
		for (const [index, edits] of spec.keyed.versions.entries()) {
			const text = edits.map(({ op, member }) => `${op === "add" ? "+" : op === "remove" ? "-" : "~"}${member}`);
			lines.push(`  v${index + 1}: ${text.join("; ")}`);
		}
	}
	for (const [index, step] of spec.steps.entries()) lines.push(`${index}. ${describeStep(step)}`);
	return lines.join("\n");
}

export const SCHEMA_NAMES = ["str", "{v}", "[str]"];

export function describeStep(step: Step): string {
	const accepting = (accepts: AcceptsSpec) => {
		const choices = Object.entries(accepts.choices).map(([key, choice]) => `${key} ${choice}`);
		return `accepting [${accepts.versions}]${choices.length > 0 ? ` (${choices.join(", ")})` : ""}`;
	};
	switch (step.kind) {
		case "serve": {
			const slow = step.slow === true ? ", slow to open" : "";
			const busy = step.busy === true ? ", a call running on the old provider" : "";
			return `serve v${step.version}${slow}${busy}, ${accepting(step.accepts)}`;
		}
		case "kserve":
			return `serve the keyed contract v${step.version}, ${accepting(step.accepts)}`;
		case "khold":
			return `hold k${step.id}: keyed v${step.version} on the server`;
		case "krelease":
			return `release k${step.id}`;
		case "kput":
			return `put ${step.member}[${step.key}] = ${step.value}`;
		case "break":
			return `the ${step.who} principal's object fails live`;
		case "retry":
			return `retry c${step.id}`;
		case "hold":
			return `hold c${step.id}: v${step.version} ${step.at === "local" ? "on the server" : "over the link"}`;
		case "release":
			return `release c${step.id}`;
		case "decide":
			return `${step.who === "server" ? "server-host holders" : "link holders"}: ${JSON.stringify(step.decision)}`;
		case "value":
			return `${step.member} := ${step.value}`;
		default:
			return step.kind;
	}
}
