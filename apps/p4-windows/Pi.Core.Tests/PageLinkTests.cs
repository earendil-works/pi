// The app's link to the page (PageLink.cs), its scripts run by the test: a hello the app sends tells the pointer its
// number, so an answer counts only with that hello's values or newer; the pointer leaves as the cover rises; a failed
// script with values reaches the model with its number, a hello that ran too, a pointer's failure the model with the
// number of the values before it and the pointer, given again at the next look; silent, the link sends nothing. The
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
	static readonly WindowState Shown = new WindowState.Shown(Pi, 1);
	static readonly WindowState Covered = new WindowState.Loading(Pi, true, new NavigationState.None());

	/// <summary>The scripts run, as written.</summary>
	readonly List<string> ran = [];

	/// <summary>What the next script runs fail with (none: they run).</summary>
	Exception? refuse;

	/// <summary>The numbers of the scripts the link reported failed.</summary>
	readonly List<long> failed = [];

	/// <summary>The numbers of the hellos the link reported ran.</summary>
	readonly List<long> delivered = [];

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
			failed.Add,
			delivered.Add,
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
		// A change and a pointer that ran are no hello's delivery (Astra, the recovery's review round 14: none ran).
		link.Update(SafeAreas.Measure(1050, new CaptionBar(48, 0, 138)));
		link.PointerAt(new CssPoint(20, 10));
		thread.Drain();
		CollectionAssert.AreEqual(new long[] { 1 }, delivered, "the hello ran");
		Assert.AreEqual(0, failed.Count);
		refuse = new InvalidOperationException("refused");
		link.Update(SafeAreas.Measure(1100, new CaptionBar(48, 0, 138)));
		link.PointerAt(Bar);
		thread.Drain();
		// The change, by its number, and the pointer's after it, by the number of the values before it (Astra, the
		// recovery's review round 2: a pointer's failure never reached the model).
		CollectionAssert.AreEqual(new long[] { 3, 3 }, failed);
		CollectionAssert.AreEqual(new long[] { 1 }, delivered);
		// The pointer is given again at the next look, also at the same point.
		refuse = null;
		int runs = ran.Count;
		link.PointerAt(Bar);
		Assert.AreEqual(runs + 1, ran.Count);
		Assert.AreEqual("""{"x":10,"y":10}""", LastPointerAt());
	});

	[TestMethod]
	public void SilentTheLinkSendsNothing()
	{
		link.Speak(false);
		Assert.IsNull(link.SendHello());
		link.Show(Shown);
		link.PointerAt(Bar);
		link.Update(SafeAreas.Measure(1100, new CaptionBar(48, 0, 138)));
		Assert.AreEqual(0, ran.Count);
	}
}
