import { Box, Spacer } from "@earendil-works/pi-tui";
import { theme } from "../theme/theme.ts";
import { ThemedText } from "./themed-text.ts";

/**
 * Box at the top of a chat redrawn after a live compaction, saying the earlier messages
 * are gone. Styled like the compaction summary it points to, so the two read as a pair.
 */
export class CompactedHistoryNoticeComponent extends Box {
	constructor(tokensBefore: number, outputPad = 1) {
		super(outputPad, 1, (t) => theme.bg("customMessageBg", t));
		const tokens = tokensBefore.toLocaleString();
		this.addChild(
			new ThemedText(() => theme.fg("customMessageLabel", "\x1b[1m[earlier messages compacted]\x1b[22m"), 0, 0),
		);
		this.addChild(new Spacer(1));
		this.addChild(
			new ThemedText(
				() =>
					theme.fg(
						"customMessageText",
						`Messages before this point (${tokens} tokens) were compacted into the summary below. `,
					) + theme.fg("dim", "/tree shows the full history."),
				0,
				0,
			),
		);
	}

	setOutputPad(outputPad: number): void {
		this.setPaddingX(outputPad);
	}
}
