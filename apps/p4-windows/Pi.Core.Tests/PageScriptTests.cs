// An async script run through DevTools' `Runtime.evaluate` (PageScript.cs): the parameters carry the script as it is
// and await its promise, its value given back; the answer's text is the script's, and a script that threw, answered no
// text or an answer that is no evaluation's fails, without the script's text (it may hold a token).
using System.Text.Json;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageScriptTests
{
	[TestMethod]
	public void TheParametersCarryTheScriptAndAwaitItsPromise()
	{
		const string script = "(async () => \"a \\\"quoted\\\" é\\n\")()";
		using var parameters = JsonDocument.Parse(PageScript.Parameters(script));
		var root = parameters.RootElement;
		Assert.AreEqual(script, root.GetProperty("expression").GetString());
		Assert.IsTrue(root.GetProperty("awaitPromise").GetBoolean());
		Assert.IsTrue(root.GetProperty("returnByValue").GetBoolean());
		Assert.AreEqual("Runtime.evaluate", PageScript.Method);
	}

	[TestMethod]
	public void TheAnswersTextIsTheScriptsAndAnythingElseFails()
	{
		Assert.AreEqual("valid", PageScript.Value("""{"result":{"type":"string","value":"valid"}}"""));
		string[] failures =
		[
			"""{"result":{"type":"object","subtype":"error"},"exceptionDetails":{"text":"Uncaught"}}""",
			// A script that threw a text: its text is no answer (Astra, sign-in review round 6).
			"""{"result":{"type":"string","value":"kept"},"exceptionDetails":{"text":"Uncaught"}}""",
			"""{"result":{"type":"boolean","value":true}}""",
			"""{"result":{"type":"undefined"}}""",
			"""{}""",
			"""[]""",
		];
		foreach (string answer in failures)
		{
			var error = Assert.ThrowsExactly<InvalidOperationException>(() => PageScript.Value(answer), answer);
			Assert.AreEqual("the page's script failed or answered no text", error.Message);
		}
	}
}
