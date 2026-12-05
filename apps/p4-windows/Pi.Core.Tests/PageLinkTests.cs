// The app's link to the page (PageLink.cs), its scripts run by the test: a hello the app sends tells the pointer its
// number, so an answer counts only with that hello's values or newer; the pointer leaves as the cover rises; a
// script's failure reaches the model's sink with its stamps, a pointer's the pointer, given again at the next look. The
// wiring PageHost and the conformance harness both delegate to (Opus, review of the migration, round 10: it was copied,
// and a mutation of PageHost's passed every test). Continuations run on the test's own thread (TestThread).
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageLinkTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly SafeAreas Values = SafeAreas.Measure(1000, new CaptionBar(48, 0, 138));
	static readonly CssPoint Bar = new(10, 10);
	static readonly WindowState Shown = new WindowState.Shown(Pi, 1, false);
	static readonly WindowState Covered = new WindowState.Loading(Pi, true, false, null, new NavigationState.None());

	/// <summary>The scripts run, as written.</summary>
	readonly List<string> ran = [];

	/// <summary>What the next script runs fail with (none: they run).</summary>
	Exception? refuse;

	/// <summary>The scripts the link reported failed, with both stamps.</summary>
	readonly List<(ScriptStamp Called, ScriptStamp Failed)> failed = [];

	/// <summary>How many stamps were taken: each differs, so the call's and the failure's are told apart.</summary>
	int stamps;

	/// <summary>The point the window may drag from, as told last.</summary>
	CssPoint? drag;

	PageLink link = null!;

	[TestInitialize]
	public void Make()
	{
		link = new PageLink(
			script =>
			{
				ran.Add(script);
				return refuse is { } error ? Task.FromException(error) : Task.CompletedTask;
			},
			number => new ScriptStamp(number, ++stamps, false),
			(called, stamped) => failed.Add((called, stamped)),
			at => drag = at,
			error => throw error);
		link.Update(Values);
		link.Trust(Pi);
	}

	/// <summary>The point the last pointer script gave, as JSON (<c>null</c>: it left the area).</summary>
	string LastPointerAt()
	{
		using var detail = Scripts.Split(ran.Last(script => Scripts.Sent(script).StartsWith("pointer "))).Detail;
		return detail.RootElement.GetProperty("at").GetRawText();
	}

	[TestMethod]
	public void TheCoverRisingTakesThePointerAwayFromThePage()
	{
		link.SendHello();
		link.Show(Shown);
		link.PointerAt(Bar);
		Assert.AreEqual("""{"x":10,"y":10}""", LastPointerAt());
		link.Show(Covered);
		Assert.AreEqual("null", LastPointerAt(), "it left as the cover rose");
	}

	[TestMethod]
	public void AHelloTellsThePointerItsNumberSoOnlyAnAnswerWithItsValuesOrNewerLetsTheWindowDrag()
	{
		Assert.AreEqual(1, link.SendHello());
		link.Show(Shown);
		link.PointerAt(Bar);
		using var detail = Scripts.Split(ran[^1]).Detail;
		long ask = detail.RootElement.GetProperty("ask").GetInt64();
		link.Answered(new PageMessage.Pointer(0, ask, null));
		Assert.IsNull(drag, "an answer with the values before the hello");
		link.Answered(new PageMessage.Pointer(1, ask, null));
		Assert.AreEqual(Bar, drag);
	}

	[TestMethod]
	public void AScriptsFailureReachesTheModelAndAPointersThePointer() => TestThread.Run(thread =>
	{
		link.SendHello();
		link.Show(Shown);
		refuse = new InvalidOperationException("refused");
		link.Update(SafeAreas.Measure(1100, new CaptionBar(48, 0, 138)));
		link.PointerAt(Bar);
		thread.Drain();
		// The change, with the stamp of its call and then of its failure, in that order (Astra, the fix review of round
		// 10); the pointer's failure is not the model's.
		var (called, stamped) = failed.Single();
		Assert.AreEqual(2, called.Number);
		Assert.AreEqual(called.Navigations + 1, stamped.Navigations);
		// The pointer is given again at the next look, also at the same point.
		refuse = null;
		int runs = ran.Count;
		link.PointerAt(Bar);
		Assert.AreEqual(runs + 1, ran.Count);
		Assert.AreEqual("""{"x":10,"y":10}""", LastPointerAt());
	});
}
