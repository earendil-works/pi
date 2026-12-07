// The page's model hooks' follow (`contract.web.ts`, `useFollowed`), run with a small hook driver (state with updaters,
// effects run after the render with their cleanups, refs): only the current references' rows are kept, so a component
// that switches through many providers holds one (Astra); a reference that stays keeps its watches across renders; the
// watches end with the component. The hooks in a browser on the real server: `hooks.test.ts`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { describe, it } from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { runInNewContext } from "node:vm";

/** `useFollowed` and what it uses below it in `contract.web.ts`, with a hook driver of one component. */
function driver() {
	const file = readFileSync(new URL("../contract.web.ts", import.meta.url), "utf8");
	const code = stripTypeScriptTypes(file.slice(file.indexOf("const NOTHING_FOLLOWED")));
	const hooks: {
		state: unknown[];
		refs: unknown[];
		deps: (readonly unknown[] | undefined)[];
		cleanups: (() => void)[];
	} = { state: [], refs: [], deps: [], cleanups: [] };
	let at = { state: 0, ref: 0, effect: 0 };
	const effects: (() => void)[] = [];
	let stops = 0;
	const sandbox = {
		Map,
		Set,
		BACKGROUND_CONTEXT: {},
		withCancel: () => {
			const controller = new AbortController();
			return {
				context: { abortSignal: controller.signal },
				cancel: () => {
					stops++;
					controller.abort();
				},
			};
		},
		useState: (initial: unknown) => {
			const i = at.state++;
			if (!(i in hooks.state)) hooks.state[i] = initial;
			const set = (next: (before: unknown) => unknown) => {
				hooks.state[i] = next(hooks.state[i]);
			};
			return [hooks.state[i], set];
		},
		useRef: (initial: unknown) => {
			const i = at.ref++;
			if (!(i in hooks.refs)) hooks.refs[i] = { current: initial };
			return hooks.refs[i];
		},
		useEffect: (run: () => (() => void) | undefined, deps: readonly unknown[]) => {
			const i = at.effect++;
			const before = hooks.deps[i];
			if (before !== undefined && before.length === deps.length && before.every((dep, k) => dep === deps[k])) return;
			hooks.deps[i] = deps;
			effects.push(() => {
				hooks.cleanups[i]?.();
				hooks.cleanups[i] = run() ?? (() => {});
			});
		},
	};
	const useFollowed = runInNewContext(`${code}\nuseFollowed`, sandbox) as (
		refs: readonly unknown[],
	) => Map<unknown, unknown>;
	return {
		render: (refs: readonly unknown[]) => {
			at = { state: 0, ref: 0, effect: 0 };
			const answer = useFollowed(refs);
			for (const effect of effects.splice(0)) effect();
			return answer;
		},
		unmount: () => {
			for (const cleanup of hooks.cleanups) cleanup?.();
		},
		stops: () => stops,
		map: () => hooks.state[0] as Map<unknown, unknown>,
	};
}

/** A reference's member answering `value` (its watch starts nothing more). */
const member = (value: unknown) => ({ watch: async () => ({ value, start: () => {} }) });

/** A provider's `ModelProviderModels` reference. */
const ref = (name: string) => ({ providerName: member(name), models: member([{ model: name }]) });

describe("the page's follow of the model lists", () => {
	it("keeps only the current references' rows when a component switches providers (Astra)", async () => {
		const hook = driver();
		for (let i = 0; i < 5; i++) {
			hook.render([ref(`p${i}`)]);
			await flush();
		}
		assert.equal(hook.map().size, 1);
	});

	it("keeps a staying reference's watches, and ends every watch with the component", async () => {
		const hook = driver();
		const one = ref("one");
		hook.render([one]);
		await flush();
		hook.render([one, ref("two")]);
		await flush();
		assert.equal(hook.stops(), 0, "the staying reference's watches kept");
		assert.equal(hook.map().size, 2);
		hook.unmount();
		assert.equal(hook.stops(), 2);
	});
});
