// Benchmark of declaring contracts with ticks (ERNDL-1304; cold, once per load): what a declaration and a history of
// tick edits cost in time, and what such a contract keeps on the heap.
//   1. declare: a remote contract of 40 methods and 20 ticks (each giving two methods, every fifth one the tick before).
//   2. evolve: ten versions on it, each renaming a tick, moving a method to another tick and adding a tick.
// Times are medians per declaration (or per ten-version history) over the rounds after a warm-up; the heap is read
// after collections with KEPT contracts (histories) alive, per contract.
// Run by hand from packages/chord (not in CI), on an otherwise idle machine:
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/contract-declare.ts [rounds=400]
import { type Contract, evolve, hostKind, method, remote, str } from "../../src/contracts/index.ts";

const ROUNDS = Number(process.argv[2] ?? 400);
const WARM_UP = 50;
const KEPT = 200;
const VERSIONS = 10;

const Server = hostKind("server");
const METHODS = Array.from({ length: 40 }, (_, index) => `m${index}`);
const TICKS = Array.from({ length: 20 }, (_, index) => `t${index}`);

/** The base contract: tick `t<i>` gives methods `m<2i>` and `m<2i+1>`, every fifth tick also the tick before it. */
function declareBase(name: string): Contract {
	const ticks = Object.fromEntries(
		TICKS.map((tick, index) => {
			const gives = [METHODS[2 * index]!, METHODS[2 * index + 1]!];
			if (index % 5 === 4) gives.push(TICKS[index - 1]!);
			return [tick, { gives }];
		}),
	);
	const methods = Object.fromEntries(METHODS.map((member) => [member, method(str(), str())]));
	// Names made at runtime: declared untyped, as a JavaScript caller would.
	const declare = remote as (name: string, declaration: object) => Contract;
	return declare(name, { version: 1, params: { id: str() }, hostAddress: () => Server(), methods, ticks });
}

/** Ten versions on `base`: version v renames `t<v>`, moves `m<2v>` to tick `t<v+10>` and adds tick `x<v>`. */
function evolveHistory(base: Contract): Contract {
	let contract = base;
	for (let step = 0; step < VERSIONS; step++) {
		const from = TICKS[step]!;
		const moved = METHODS[2 * step]!;
		const target = TICKS[step + 10]!;
		const editor = (e: never) => {
			const edit = e as {
				renameTick(from: string, to: string): typeof edit;
				changeTick(tick: string, change: { gives: readonly string[] }): typeof edit;
				addTick(tick: string, declaration: object): typeof edit;
			};
			const gives = [METHODS[2 * (step + 10)]!, METHODS[2 * (step + 10) + 1]!, moved];
			return edit
				.renameTick(from, `${from}r`)
				.changeTick(`${from}r`, { gives: [METHODS[2 * step + 1]!] })
				.changeTick(target, { gives: (step + 10) % 5 === 4 ? [...gives, TICKS[step + 9]!] : gives })
				.addTick(`x${step}`, {});
		};
		contract = (evolve as unknown as (contract: Contract, edit: (e: never) => unknown) => Contract)(contract, editor);
	}
	return contract;
}

const median = (list: number[]) => [...list].sort((x, y) => x - y)[Math.floor(list.length / 2)]!;
const gc = (globalThis as { gc?: () => void }).gc;
if (gc === undefined) throw new Error("run with --expose-gc");

/** The settled heap. */
function heap(): number {
	for (let index = 0; index < 4; index++) gc!();
	return process.memoryUsage().heapUsed;
}

/** Times `make` ROUNDS times (median after the warm-up, µs), then keeps KEPT of its results for the heap per result. */
function measure(name: string, make: (index: number) => Contract): void {
	const times: number[] = [];
	for (let index = 0; index < ROUNDS; index++) {
		const start = performance.now();
		make(index);
		times.push(performance.now() - start);
	}
	const before = heap();
	const kept = Array.from({ length: KEPT }, (_, index) => make(ROUNDS + index));
	const each = (heap() - before) / KEPT / 1024;
	console.log(`${name}: ${(median(times.slice(WARM_UP)) * 1000).toFixed(1)} µs, ${each.toFixed(1)} KiB kept each`);
	if (kept.length !== KEPT) throw new Error("kept");
}

console.log(`contracts of 40 methods and 20 ticks, ${ROUNDS} rounds (Node ${process.versions.node})`);
measure("1. declare", (index) => declareBase(`bench.declared${index}`));
const base = declareBase("bench.base");
measure(`2. evolve ${VERSIONS} versions`, () => evolveHistory(base));
