// The bridge's calls into one web view (WebViewBridge.cs), its scripts run by the test and held as long as it likes, as
// WebView2 may take its time: the scripts run one after the other in the order sent, each once the one before was run,
// also when that one failed; a pointer goes in its place among them unless a newer one was given before its turn (the
// ones between left out), so one given after a hello reaches the page after it, and one given before a change before
// it; what waits when the Pi trusted changes (a sign-in, also to the same Pi) goes nowhere; the numbers grow with each
// hello and change, none before values or while signed out, and never start again in this web view, also not across a
// sign-in; a change is sent only while a Pi is trusted; every script is observed, a pointer's apart with its check that
// it is still the latest, one with values with its stamp, taken when its turn comes, not when it was queued.
// Continuations run on the test's own thread (TestThread), as on the window's dispatcher.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class WebViewBridgeTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly SafeAreas Values = SafeAreas.Measure(1000, new CaptionBar(48, 0, 138));
	static readonly SafeAreas Wider = SafeAreas.Measure(1100, new CaptionBar(48, 0, 138));

	/// <summary>
	/// The scripts run so far, as kind and number and as written, and the run of each, to finish as the test says.
	/// </summary>
	readonly List<(string Sent, string Script, TaskCompletionSource Done)> runs = [];
	/// <summary>
	/// Each script sent, as observed: its task and, for one with values (whose failure goes to the model), its stamps,
	/// for a pointer's (whose failure goes to the pointer), whether it is still the latest pointer.
	/// </summary>
	readonly List<(Task Sent, Func<(ScriptStamp Called, ScriptStamp Failed)>? Stamped, Func<bool>? Latest)> observed =
		[];

	/// <summary>How many navigations started, as the model would stamp them: the test moves it.</summary>
	int navigations;

	/// <summary>
	/// What the next script run fails with at once, as WebView2 may (none: it runs as the test says): thrown by the call
	/// itself if <c>Throws</c>, else as the task it returns.
	/// </summary>
	(Exception Error, bool Throws)? refuseAtOnce;

	WebViewBridge bridge = null!;

	[TestInitialize]
	public void Make() => bridge = new WebViewBridge(
		script =>
		{
			var done = new TaskCompletionSource();
			runs.Add((Scripts.Sent(script), script, done));
			if (refuseAtOnce is { Throws: true } thrown) throw thrown.Error;
			return refuseAtOnce is { } refused ? Task.FromException(refused.Error) : done.Task;
		},
		number => new ScriptStamp(number, navigations, Navigating: false),
		(sent, stamped) => observed.Add((sent, stamped, null)),
		(sent, latest) => observed.Add((sent, null, latest)));

	string[] Ran => [.. runs.Select(run => run.Sent)];

	/// <summary>The point the <paramref name="run"/>-th script run gave, as JSON.</summary>
	string At(int run)
	{
		using var detail = Scripts.Split(runs[run].Script).Detail;
		return detail.RootElement.GetProperty("at").GetRawText();
	}

	/// <summary>Values in place and the Pi trusted: numbers to give.</summary>
	void SignIn()
	{
		bridge.Update(Values);
		bridge.Trust(Pi);
	}

	[TestMethod]
	public void ScriptsRunOneAfterTheOtherInTheOrderSentAlsoAfterAFailure() => TestThread.Run(thread =>
	{
		SignIn();
		bridge.Hello(bridge.TakeNumber()!.Value);
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Update(Wider);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "hello 1" }, Ran, "the hello runs; the rest waits for it");
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "hello 1", "pointer 1" }, Ran);
		runs[1].Done.SetException(new InvalidOperationException("the pointer failed"));
		thread.Drain();
		CollectionAssert.AreEqual(
			new[] { "hello 1", "pointer 1", "values 2" }, Ran, "a failure holds up nothing after it");
		Assert.AreEqual(3, observed.Count, "every script observed");
		Assert.IsTrue(observed[1].Sent.IsFaulted);
		// Each script with values observed with its number, for the model to tell a superseded failure.
		CollectionAssert.AreEqual(
			new long?[] { 1, null, 2 }, observed.Select(script => script.Stamped?.Invoke().Called.Number).ToArray());
		Assert.AreEqual(2, bridge.LatestNumber);
	});

	[TestMethod]
	public void AScriptIsStampedWhenItsTurnComesNotWhenItWasQueued() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 8: a retry queued behind a pointer held in flight was stamped before a
		// download that started and ended while it waited, and its own failure was taken for an abort.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Hello(bridge.TakeNumber()!.Value);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1" }, Ran, "the hello waits behind the pointer");
		navigations = 2;
		runs[0].Done.SetResult();
		thread.Drain();
		runs[1].Done.SetException(new InvalidOperationException("refused"));
		thread.Drain();
		Assert.AreEqual(2, observed[1].Stamped!().Called.Navigations, "stamped when WebView2 was called");
	});

	[TestMethod]
	public void AScriptsFailureIsStampedWhenItFailedNotWhenItIsHeard() => TestThread.Run(thread =>
	{
		// Astra, the fix review of round 8: a script WebView2 refused at once was taken for one a navigation aborted,
		// when the navigation started before its failure was heard (a later turn).
		SignIn();
		// Both forms of refusing at once (Astra, review of the migration, round 9); not 0: a stamp never taken (default)
		// would read 0 (Astra, the re-review of round 8's fixes).
		foreach (bool throws in new[] { false, true })
		{
			navigations = 3;
			refuseAtOnce = (new InvalidOperationException("refused"), throws);
			bridge.Hello(bridge.TakeNumber()!.Value);
			navigations = 4;
			thread.Drain();
			var (called, failed) = observed[^1].Stamped!();
			Assert.AreEqual(3, called.Navigations, $"throws: {throws}");
			Assert.AreEqual(3, failed.Navigations, $"stamped as it failed, before the navigation (throws: {throws})");
		}
		// One that fails later is stamped then.
		refuseAtOnce = null;
		bridge.Update(Wider);
		thread.Drain();
		navigations = 2;
		runs[^1].Done.SetException(new InvalidOperationException("aborted"));
		thread.Drain();
		Assert.AreEqual(2, observed[^1].Stamped!().Failed.Navigations);
	});

	[TestMethod]
	public void ThePointerGoesAsTheLatestOnceTheOneBeforeWasRunAndAfterAHelloSentBeforeIt() => TestThread.Run(thread =>
	{
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Pointer(2, new CssPoint(11, 10));
		bridge.Hello(bridge.TakeNumber()!.Value);
		bridge.Pointer(3, new CssPoint(12, 10));
		bridge.Pointer(4, null);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1" }, Ran);
		runs[0].Done.SetResult();
		thread.Drain();
		// The hello was sent before the latest pointer: it runs first, the pointer once it was run; the pointers between
		// are left out.
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 1" }, Ran);
		runs[1].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 1", "pointer 4" }, Ran);
		Assert.AreEqual("null", At(2), "pointer 4's own point");
		runs[2].Done.SetException(new OperationCanceledException("aborted"));
		thread.Drain();
		// A pointer that failed lets the next go all the same.
		bridge.Pointer(5, new CssPoint(13, 10));
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 1", "pointer 4", "pointer 5" }, Ran);
	});

	[TestMethod]
	public void APointerKeepsItsPlaceAmongTheMessages() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 3: a pointer given while one was on its way went out after a change sent
		// after it.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Pointer(2, new CssPoint(11, 10));
		bridge.Update(Wider);
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 2" }, Ran);
		runs[1].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 2", "values 1" }, Ran);
	});

	[TestMethod]
	public void APointerMovingWhileAScriptIsHeldTakesOnePlace() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 3: each move took a place of its own while a script was held.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		for (int ask = 2; ask <= 100; ask++) bridge.Pointer(ask, new CssPoint(ask, 10));
		Assert.AreEqual(2, observed.Count, "the pointer on its way and one place waiting");
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 100" }, Ran);
		Assert.AreEqual("""{"x":100,"y":10}""", At(1), "pointer 100's own point");
	});

	[TestMethod]
	public void APointerThatFailedAfterANewerOneWasGivenFailsNoOne() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 4: such failures asked the page again and then signed in again; also one
		// heard (on a later turn) after the newer pointer was given.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		runs[0].Done.SetException(new OperationCanceledException("aborted"));
		Assert.IsTrue(observed[0].Latest!(), "pointer 1: the latest when it failed");
		bridge.Pointer(2, new CssPoint(11, 10));
		thread.Drain();
		Assert.IsFalse(observed[0].Sent.IsCompletedSuccessfully);
		Assert.IsFalse(observed[0].Latest!(), "pointer 1: 2 replaced it before its failure was heard");
		// The latest one's failure goes to the pointer; a hello's is the model's.
		runs[1].Done.SetException(new OperationCanceledException("aborted"));
		thread.Drain();
		Assert.IsFalse(observed[1].Sent.IsCompletedSuccessfully);
		Assert.IsTrue(observed[1].Latest!(), "pointer 2: the latest");
		bridge.Hello(bridge.TakeNumber()!.Value);
		bridge.Pointer(3, null);
		Assert.IsNull(observed[2].Latest, "the hello: the model's");
	});

	[TestMethod]
	public void WhatWaitsAtASignInGoesNowhere() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 2: a queued hello ran in the document of a sign-in given up, and a
		// waiting pointer took the next sign-in's origin.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Hello(bridge.TakeNumber()!.Value);
		bridge.Pointer(2, new CssPoint(11, 10));
		// Signed out and in again, to the same Pi.
		bridge.Trust(null);
		bridge.Trust(Pi);
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1" }, Ran, "neither the hello nor the pointer waiting");
		Assert.IsTrue(observed[1].Sent.IsCompletedSuccessfully, "the hello: nowhere to fail");
		// What this sign-in sends goes, a pointer first: the place the one before held is no more.
		bridge.Pointer(3, null);
		bridge.Hello(bridge.TakeNumber()!.Value);
		thread.Drain();
		runs[1].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 3", "hello 2" }, Ran);
	});

	[TestMethod]
	public void NumbersGrowWithEachHelloAndChangeAndNeverStartAgain() => TestThread.Run(thread =>
	{
		Assert.IsNull(bridge.TakeNumber(), "no values");
		bridge.Update(Values);
		Assert.IsNull(bridge.TakeNumber(), "no Pi trusted");
		bridge.Trust(Pi);
		Assert.AreEqual(1, bridge.TakeNumber());
		bridge.Update(Wider);
		// Signed out: nothing sent, no number; signed in again, the numbers go on.
		bridge.Trust(null);
		bridge.Update(Values);
		bridge.Pointer(1, null);
		Assert.IsNull(bridge.TakeNumber());
		bridge.Trust(Pi);
		bridge.Hello(bridge.TakeNumber()!.Value);
		foreach (var run in runs.ToList()) run.Done.SetResult();
		thread.Drain();
		foreach (var run in runs.ToList()) run.Done.TrySetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "values 2", "hello 3" }, Ran);
	});
}
