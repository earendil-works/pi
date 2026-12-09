// A consumer switching the flow of its mounted sign-in form without keying it itself.

import { Button, Stack } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { PageRoot, SignInForm } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { FLOWS, messages } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PageRoot, SignInProbe);
});

function SignInProbe() {
	const [flow, setFlow] = useState(FLOWS[0]);
	const [done, setDone] = useState("");
	return (
		<Stack>
			<Button data-switch-flow onClick={() => setFlow(FLOWS[1])}>
				Mail
			</Button>
			<SignInForm flow={flow} serviceName={flow === FLOWS[0] ? "Calendar" : "Mail"} onDone={setDone} />
			<output data-finished-attempt>{done}</output>
		</Stack>
	);
}
