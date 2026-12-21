// What the agent reads of a person's review comments (`send.ts`'s `commentsText`): an element naming the repository, a
// comment each with its place, its quote and what it says, everything escaped.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommentId } from "../contract.ts";
import { commentsText } from "../send.ts";

describe("sent comments as the agent reads them", () => {
	it("names each comment's place and escapes what could close an element", () => {
		const text = commentsText({
			root: "/repo",
			comments: [
				{
					comment: "c1" as CommentId,
					path: "src/a.ts",
					side: "new",
					line: 3,
					endLine: 4,
					quote: ["if (a < b) {", '  say("</text>");'],
					body: "Why <b>here</b> & not there?",
				},
				{
					comment: "c2" as CommentId,
					path: "b.md",
					side: "old",
					line: 1,
					endLine: 1,
					quote: [],
					body: "ok",
					reply: true,
				},
			],
		});
		assert.equal(
			text,
			[
				'<review-comments root="/repo">',
				'<comment id="c1" path="src/a.ts" side="new" lines="3-4">',
				"<quote>",
				"if (a &lt; b) {",
				"  say(&quot;&lt;/text&gt;&quot;);",
				"</quote>",
				"<text>Why &lt;b&gt;here&lt;/b&gt; &amp; not there?</text>",
				"</comment>",
				'<comment id="c2" path="b.md" side="old" lines="1" reply="true">',
				"<text>ok</text>",
				"</comment>",
				"</review-comments>",
			].join("\n"),
		);
	});
});
