// Names folded and searched (`fold.ts`): folded is decomposed, marks dropped, lower case, the same string when nothing
// changes; a search's folded words each start a word of the name; the page's rule over whole lists (`compareNames`,
// `matchesWords`) is the same fold and word rule, its folded names kept per row object only while the row lives.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareNames, foldName, matches, matchesWords, wordsOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { collected } from "../until.ts";

describe("a name folded and searched", () => {
	it("folds case and accents, and gives the name itself when nothing changes", () => {
		assert.deepEqual(["Zebra", "Ärger", "apple"].map(foldName), ["zebra", "arger", "apple"]);
		const plain = "already plain";
		assert.equal(foldName(plain), plain);
		assert.deepEqual(["Zebra", "apple", "Arm", "Ärger"].map(foldName).sort(), ["apple", "arger", "arm", "zebra"]);
	});

	it("matches when each of the search's words starts a word of the name", () => {
		assert.deepEqual(wordsOf("Ärger  Box-2"), ["arger", "box", "2"]);
		assert.equal(matches("This device", ["dev"]), true);
		assert.equal(matches("This device", ["vice"]), false);
		assert.equal(matches("Cloud box", ["bo", "cl"]), true);
		assert.equal(matches("Leo's Wish list", wordsOf("li wi")), true);
		assert.equal(matches("anything", []), true);
	});

	it("matches CJK words inside a run while keeping English word-prefix matching and separator boundaries", () => {
		const board = "协作看板 · Kanban";
		assert.deepEqual(wordsOf(board), ["协作看板", "kanban"]);
		assert.equal(matchesWords(board, "协作"), true);
		assert.equal(matchesWords(board, "看板"), true);
		assert.equal(matchesWords(board, "Kanban"), true);
		assert.equal(matchesWords(board, "kanban"), true);
		assert.equal(matchesWords(board, "kan"), true);
		assert.equal(matchesWords(board, "ban"), false, "English stays prefix-only");
		assert.equal(matchesWords(board, "协作 Kanban"), true);
		assert.equal(matchesWords(board, "看板 kan"), true);
		assert.equal(matchesWords(board, "kan 看板"), true, "multi-word query matches in any order");
		assert.equal(matchesWords(board, "板看"), false, "one CJK term must stay contiguous and in order");
		assert.equal(matchesWords(board, "板 看"), true, "space-separated CJK terms match independently");
		assert.equal(matchesWords(board, "·"), true, "punctuation-only query has no words");
		assert.equal(matchesWords(board, "   "), true);

		// Spaces and punctuation end a CJK run so a term never bridges across a break.
		assert.equal(matchesWords("解压，缩小", "压缩"), false);
		assert.equal(matchesWords("解压 缩小", "压缩"), false);
		assert.equal(matchesWords("协作 · 看板", "协作看板"), false);
		assert.equal(matchesWords("协作 · 看板", "协作 看板"), true);
		assert.equal(matchesWords("协作 · 看板", "看板"), true);
	});

	it("splits CJK from adjacent Latin and digits, and matches Chinese, Japanese and Korean", () => {
		// Mixed CJK and Latin/digits without spaces.
		assert.deepEqual(wordsOf("协作看板Kanban"), ["协作看板", "kanban"]);
		assert.equal(matchesWords("协作看板Kanban", "看板"), true);
		assert.equal(matchesWords("协作看板Kanban", "Kanban"), true);
		assert.equal(matchesWords("协作看板Kanban", "ban"), false);
		assert.equal(matchesWords("Android看板", "droid看板"), false, "mixed query does not widen English to substring");
		assert.equal(matchesWords("Android看板", "and看板"), true);
		assert.equal(matchesWords("数据库PostgreSQL", "PostgreSQL"), true);
		assert.equal(matchesWords("数据库PostgreSQL", "post"), true);
		assert.equal(matchesWords("数据库PostgreSQL", "sql"), false);
		assert.equal(matchesWords("数据库PostgreSQL", "据库"), true);
		assert.equal(matchesWords("第2版文档", "2"), true);
		assert.equal(matchesWords("第2版文档", "文档"), true);
		assert.equal(matchesWords("ＡＢＣ看板１２３", "abc"), true);
		assert.equal(matchesWords("ＡＢＣ看板１２３", "bc"), false);
		assert.equal(matchesWords("ＡＢＣ看板１２３", "123"), true);
		assert.equal(matchesWords("ＡＢＣ看板１２３", "看板"), true);

		// Japanese: Hiragana, Katakana, Kanji, long vowel mark (full/halfwidth), dakuten.
		assert.equal(matchesWords("ユーザーIDとボタン", "ユーザー"), true);
		assert.equal(matchesWords("ユーザーIDとボタン", "ID"), true);
		assert.equal(matchesWords("ユーザーIDとボタン", "ボタン"), true);
		assert.equal(matchesWords("ユーザーIDとボタン", "ﾎﾞﾀﾝ"), true);
		assert.equal(matchesWords("ユーザーIDとボタン", "d"), false);
		assert.equal(matchesWords("コラボレーション", "レーション"), true);
		assert.equal(matchesWords("コラボ看板 · カンバン", "看板"), true);
		assert.equal(matchesWords("コラボ看板 · カンバン", "ｶﾝﾊﾞﾝ"), true);
		assert.equal(matchesWords("かんばんボード", "ばん"), true);
		assert.equal(matchesWords("かんばんボード", "ボード"), true);

		// Korean: Hangul syllables, spaces, mixed with Latin.
		assert.equal(matchesWords("협업칸반 · Kanban", "협업"), true);
		assert.equal(matchesWords("협업칸반 · Kanban", "칸반"), true);
		assert.equal(matchesWords("협업칸반 · Kanban", "반"), true);
		assert.equal(matchesWords("협업칸반 · Kanban", "Kanban"), true);
		assert.equal(matchesWords("협업칸반 · Kanban", "ban"), false);
		assert.equal(matchesWords("로그인 버튼", "버튼"), true);
		assert.equal(matchesWords("로그인 버튼", "그인"), true);
		assert.equal(matchesWords("로그인 버튼", "인버"), false);
		assert.equal(matchesWords("로그인API설정", "API"), true);
		assert.equal(matchesWords("로그인API설정", "설정"), true);
		assert.equal(matchesWords("로그인API설정", "pi"), false);
		assert.equal(matchesWords("한국어", "국어"), true);
		assert.equal(matchesWords("한국어", "안"), false);
		assert.equal(matchesWords("한국어", "나"), false);
	});
});

describe("the page's name rule", () => {
	// Names with accents, case and several words: what the server folds and searches.
	const NAMES = ["Ärger", "apple", "Zebra", "Leo's Wish list", "Wild lilies", "Ölbild", "arm"];

	it("compareNames orders by the folded name, as the server's lists did, the id breaking ties", () => {
		const rows = NAMES.map((name, i) => ({ thing: ids.thing(`r${i}`), name }));
		const sorted = [...rows].sort(compareNames).map(({ name }) => name);
		const server = [...NAMES].sort((a, b) => (foldName(a) < foldName(b) ? -1 : foldName(a) > foldName(b) ? 1 : 0));
		assert.deepEqual(sorted, server);
		assert.deepEqual(
			[
				{ thing: ids.thing("b"), name: "Same" },
				{ thing: ids.thing("a"), name: "same" },
			]
				.sort(compareNames)
				.map(({ thing }) => thing),
			["a", "b"],
		);
	});

	it("matchesWords is the server's word rule: each folded word of the query starts a word of the name", () => {
		for (const query of ["", "ar", "li WI", "ish", "ÖL", "z"]) {
			for (const name of NAMES)
				assert.equal(matchesWords(name, query), matches(name, wordsOf(query)), `${name}/${query}`);
		}
		assert.equal(matchesWords("Leo's Wish list", "li WI"), true);
		assert.equal(matchesWords("Leo's Wish list", "ish"), false);
		assert.equal(matchesWords("Ärger", "ar"), true);
	});

	it("breaks a tie of equal folded names by the row's own key: a kind's title by its kind, a machine by its id", () => {
		const titles = [
			{ kind: ids.kind("z.kind"), name: "Same" },
			{ kind: ids.kind("a.kind"), name: "same" },
		];
		assert.deepEqual(
			titles.sort(compareNames).map(({ kind }) => kind),
			["a.kind", "z.kind"],
		);
		// @ts-expect-error a row with no key of its own would tie with every row of its name
		compareNames({ name: "a" }, { name: "b" });
	});

	it("keeps a row's folded name no longer than the row (a WeakMap by the row)", async () => {
		const ref = (() => {
			const rows = [
				{ thing: ids.thing("a"), name: "Zebra" },
				{ thing: ids.thing("b"), name: "Ärger" },
			];
			rows.sort(compareNames);
			return new WeakRef(rows[0]!);
		})();
		assert.ok(await collected([ref]));
	});
});
