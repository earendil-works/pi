// A press on the cover (PressHold.cs) goes to the web view there; one it does not take (none there, one starting or
// done) is held, the latest only, and goes to the next that started until one takes it, once.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PressHoldTests
{
	[TestMethod]
	public void APressGoesNowOrIsHeldUntilAWebViewThatStartedTakesItOnce()
	{
		var hold = new PressHold<List<string>>();
		var declining = new List<string>();
		var taking = new List<string>();
		hold.Press(taking, Press("reload", declining));
		CollectionAssert.AreEqual(new[] { "reload" }, taking, "taken now");
		// None there (Astra, the recovery's review round 13: this case was overwritten before it was checked): held for
		// the next that started, once.
		hold.Press(null, Press("show anyway", declining));
		var started = new List<string>();
		hold.Started(started);
		hold.Started(started);
		CollectionAssert.AreEqual(new[] { "show anyway" }, started);
		// One that does not take it (starting, or its browser gone), then a web view that started and does not take it
		// either (Astra, round 6: the press was dropped as delivered): held on, the latest only, and the next takes it.
		hold.Press(null, Press("show anyway", declining));
		hold.Press(declining, Press("sign in", declining));
		hold.Started(declining);
		var next = new List<string>();
		hold.Started(next);
		hold.Started(next);
		CollectionAssert.AreEqual(new[] { "sign in", "sign in" }, declining, "offered, not taken");
		CollectionAssert.AreEqual(new[] { "sign in" }, next);
	}

	/// <summary>
	/// A press named <paramref name="name"/>, recorded where offered, taken by every web view but
	/// <paramref name="declining"/>.
	/// </summary>
	static Func<List<string>, bool> Press(string name, List<string> declining) => host =>
	{
		host.Add(name);
		return host != declining;
	};
}
