// A page base of the lazy modules test (`test/lazy-modules.test.ts`): React draws what a module loaded with a literal
// `import()` gives, once a click asks for it, as base page code loads a heavy library at its first use.

import { useState } from "react";
import { createRoot } from "react-dom/client";

/** A button drawing the lazy module's text once clicked. */
function Page() {
	const [text, setText] = useState<string | undefined>(undefined);
	const load = () => void import("./drawing.ts").then(({ drawing }) => setText(drawing()));
	return (
		<button type="button" id="load" onClick={load}>
			{text ?? "not loaded"}
		</button>
	);
}

createRoot(document.getElementById("root")!).render(<Page />);
