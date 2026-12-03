// The app's scripts into the page as the tests read them (HostBridge.cs writes them): a guard on the Pi's origin, then
// the dispatch of `pi-host` with the message as its detail, and nothing else.
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Pi.Core.Tests;

/// <summary>The app's scripts, read back.</summary>
static partial class Scripts
{
	const string Dispatch = " dispatchEvent(new CustomEvent(\"pi-host\", { detail: ";
	const string End = " }));";

	/// <summary>
	/// <paramref name="script"/>'s guard and its message, asserting it has no other part (nothing set on
	/// <c>window</c>).
	/// </summary>
	public static (string Guard, JsonDocument Detail) Split(string script)
	{
		int at = script.IndexOf(Dispatch, StringComparison.Ordinal);
		Assert.IsTrue(at > 0 && script.EndsWith(End, StringComparison.Ordinal), script);
		StringAssert.DoesNotMatch(script, PiHost(), "nothing set on window");
		return (script[..at], JsonDocument.Parse(script[(at + Dispatch.Length)..^End.Length]));
	}

	/// <summary>The message's kind and number (a <c>hello</c>'s or <c>values</c>' <c>sequence</c>, a pointer's
	/// <c>ask</c>), as <c>kind number</c>.</summary>
	public static string Sent(string script)
	{
		using var detail = Split(script).Detail;
		var root = detail.RootElement;
		string kind = root.GetProperty("kind").GetString()!;
		return $"{kind} {root.GetProperty(kind == "pointer" ? "ask" : "sequence").GetInt64()}";
	}

	[GeneratedRegex("piHost")]
	private static partial Regex PiHost();
}
