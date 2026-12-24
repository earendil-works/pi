// History's FTS syntax: keywords are required; phrases and prefixes are recognized, operators are not.

import assert from "node:assert/strict";
import { it } from "node:test";
import { historyMatch } from "../history-query.ts";

it("requires all terms, interprets quoted phrases and prefixes, and never accepts raw MATCH syntax", () => {
	assert.equal(historyMatch("tx.draft"), '"tx draft"');
	assert.equal(historyMatch("next/diff.ts R6"), '"next diff ts" AND "R6"');
	assert.equal(historyMatch("compac* reload"), '"compac"* AND "reload"');
	assert.equal(historyMatch('"exact phrase" other'), '"exact phrase" AND "other"');
	assert.equal(historyMatch("用React写 压缩*"), '"用 React 写" AND "压 缩"*');
	assert.equal(historyMatch('a OR b NEAR( "c'), '"a" AND "OR" AND "b" AND "NEAR" AND "c"');
	assert.equal(historyMatch("  ... --- "), undefined);
});
