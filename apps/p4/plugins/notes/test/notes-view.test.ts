// The notes page's rows (`notes-view.tsx`): a note added leaves every other row's props as they were, the callbacks
// included, so `NoteRow`'s `memo` skips them (cost audit 5; Astra). The view runs with React's own hooks through its
// server renderer, the things layer's `useAction`, `useErrorText` and `useMessageText` as they are, and the rest of the
// page's API stubbed: the props `memo` compares are checked, not a DOM's renders (the browser tier, ERNDL-1271).

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import vm from "node:vm";
import { transform } from "esbuild";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

/** A module of this repository compiled to CommonJS and run with `modules` as what it imports (by specifier). */
async function load(path: string, modules: Record<string, unknown>): Promise<Record<string, unknown>> {
	const source = await readFile(new URL(path, import.meta.url), "utf8");
	const { code } = await transform(source, {
		loader: path.endsWith(".tsx") ? "tsx" : "ts",
		format: "cjs",
		jsx: "automatic",
	});
	const module = { exports: {} as Record<string, unknown> };
	vm.runInNewContext(code, { module, exports: module.exports, require: (id: string) => modules[id] ?? {} });
	return module.exports;
}

/** A row's element as `NotesView` draws it: the memo component and its props. */
type RowElement = { readonly props: Record<string, unknown> };

it("a note added leaves every other row's props as they were, its callbacks included (Astra)", async () => {
	const language = { subscribe: () => () => {}, read: () => undefined };
	const web: Record<string, unknown> = {
		useHost: () => ({}),
		useMessages: () => ({ t: (key: string) => key }),
		useWatch: (value: unknown) => value,
		useAgentName: () => "an agent",
		// `contract.web.ts` defines its component tokens when it loads; none is rendered here.
		defineComponent: () => () => null,
	};
	const modules: Record<string, unknown> = {
		react: React,
		"react/jsx-runtime": jsx,
		"@earendil-works/p4/v1": { hostLanguage: () => language, withTicks: (ref: unknown) => ref },
		"@earendil-works/p4/v1/web": web,
	};
	modules["./texts.ts"] = await load("../../things/texts.ts", modules);
	web.useAction = (await load("../../things/contract.web.ts", modules)).useAction;
	const NotesView = (await load("../notes-view.tsx", modules)).NotesView as (props: unknown) => {
		props: { children: ({ type?: unknown; props: { children: RowElement[] } } | undefined)[] };
	};
	const note = { id: "a", text: "a", author: { kind: "server" }, at: 0 };
	// A writer's reference (`withTicks` answers it for both ticks): its list, then the same list with one note added.
	const ref = { list: { rows: [note], moreAfter: false } };
	const seen: Record<string, unknown>[] = [];
	function Page() {
		const [turn, setTurn] = React.useState(0);
		const list = NotesView({ ref }).props.children.find((child) => child?.type === "ul");
		seen.push(list!.props.children[0]!.props);
		if (turn === 0) {
			ref.list = { ...ref.list, rows: [note, { ...note, id: "b" }] };
			setTurn(1);
		}
		return null;
	}
	renderToStaticMarkup(React.createElement(Page));
	assert.equal(seen.length, 2);
	const [before, after] = seen as [Record<string, unknown>, Record<string, unknown>];
	assert.deepEqual(
		Object.keys(before).filter((key) => !Object.is(before[key], after[key])),
		[],
	);
});
