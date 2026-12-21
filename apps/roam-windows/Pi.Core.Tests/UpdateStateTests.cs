// The updater's table (UpdateState.cs), transition by transition. The schedule: a check at launch when the last is 4 h
// old or more, none was made or the clock went back past it, else the next one at the last check's time plus 4 h; then
// every 4 h, a check due while another check, a download or a restart is under way skipped. A newer version read is
// downloaded (with automatic download off, made known only), and once staged offers Restart to Update and forgets the
// last check; the next check asks for one newer than the known update. What is remembered as the last check: a check
// that ends with nothing to download, a failure or an update made known, and a failed download; never while an update
// is staged (every launch then checks at once). A check that fails, a feed refused, a download or a restart that fails
// keep the version and the known update, show the failure, and try nothing before the next check; a later check that
// succeeds clears it. Restart to Update only while an update is known and no restart is under way or waiting; asked
// during a check or a download, it waits for that work's end, whatever its result.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class UpdateStateTests
{
	static readonly PackageVersion Running = new(2026, 1208, 1614, 0);
	static readonly DateTimeOffset Now = new(2026, 12, 8, 18, 0, 0, TimeSpan.Zero);
	static readonly TimeSpan Every = UpdateMachine.Every;
	static readonly UpdateOffer Newer = new(new(2026, 1208, 1700, 0), new("https://dl.earendil.com/a.msixbundle"));
	static readonly UpdateOffer Newest = new(new(2026, 1208, 1800, 0), new("https://dl.earendil.com/b.msixbundle"));
	static readonly KnownUpdate Staged = new KnownUpdate.Staged(Newer);
	static readonly UpdateEffect Remember = new UpdateEffect.Remember(Now);
	static readonly UpdateEffect Restart = new UpdateEffect.Restart();

	static UpdateMachine Idle(bool autoDownload = true, KnownUpdate? known = null, UpdateFailure? failure = null) =>
		UpdateMachine.Start(Running, autoDownload) with { Known = known, Failure = failure };

	static UpdateMachine In(UpdateState state, KnownUpdate? known = null) => Idle(known: known) with { State = state };

	static FeedReading.Offer Offer(UpdateOffer offer) => new(offer.Version, offer.Bundle);

	static void Expect(UpdateMachine from, UpdateEvent @event, UpdateMachine to, params UpdateEffect[] effects)
	{
		var (next, actual) = from.Take(@event);
		Assert.AreEqual(to, next, $"{from} + {@event}");
		CollectionAssert.AreEqual(effects, actual.ToArray(), $"{from} + {@event}");
	}

	static readonly UpdateEffect[] CheckNow = [new UpdateEffect.Schedule(Now + Every), new UpdateEffect.Check(Running)];

	[TestMethod]
	public void ACheckAtLaunchWhenTheLastIsOverdue()
	{
		var checking = In(new UpdateState.Checking());
		Expect(Idle(), new UpdateEvent.Launched(Now, null), checking, CheckNow);
		Expect(Idle(), new UpdateEvent.Launched(Now, Now - Every), checking, CheckNow);
		Expect(Idle(), new UpdateEvent.Launched(Now, Now - TimeSpan.FromDays(30)), checking, CheckNow);
		Expect(Idle(), new UpdateEvent.Launched(Now, Now + TimeSpan.FromMinutes(1)), checking, CheckNow);
	}

	[TestMethod]
	public void NoCheckAtLaunchWithinFourHoursOfTheLast()
	{
		var last = Now - Every + TimeSpan.FromSeconds(1);
		Expect(Idle(), new UpdateEvent.Launched(Now, last), Idle(), new UpdateEffect.Schedule(last + Every));
		Expect(Idle(), new UpdateEvent.Launched(Now, Now), Idle(), new UpdateEffect.Schedule(Now + Every));
	}

	[TestMethod]
	public void ACheckEveryFourHoursOneAtATime()
	{
		Expect(Idle(), new UpdateEvent.Due(Now), In(new UpdateState.Checking()), CheckNow);
		UpdateState[] busy =
			[new UpdateState.Checking(), new UpdateState.Downloading(Newer), new UpdateState.Restarting()];
		foreach (var state in busy)
			Expect(In(state, Staged), new UpdateEvent.Due(Now), In(state, Staged), new UpdateEffect.Schedule(Now + Every));
		// A second launch event changes nothing.
		Expect(In(new UpdateState.Checking()), new UpdateEvent.Launched(Now, null), In(new UpdateState.Checking()));
	}

	[TestMethod]
	public void ANewerVersionIsDownloadedThenOfferedAndTheLastCheckForgotten()
	{
		var downloading = In(new UpdateState.Downloading(Newer));
		Expect(
			In(new UpdateState.Checking()), new UpdateEvent.Checked(Now, Offer(Newer)), downloading,
			new UpdateEffect.Download(Newer));
		Assert.IsFalse(downloading.OffersRestart);
		var staged = Idle(known: Staged);
		Expect(downloading, new UpdateEvent.Downloaded(), staged, new UpdateEffect.Forget());
		Assert.IsTrue(staged.OffersRestart);
	}

	[TestMethod]
	public void WithAutomaticDownloadOffANewerVersionIsOnlyMadeKnown()
	{
		var available = Idle(autoDownload: false, known: new KnownUpdate.Available(Newer));
		Expect(
			Idle(autoDownload: false) with { State = new UpdateState.Checking() },
			new UpdateEvent.Checked(Now, Offer(Newer)), available, Remember);
		Assert.IsTrue(available.OffersRestart);
		Expect(
			available, new UpdateEvent.RestartAsked(), available with { State = new UpdateState.Restarting() }, Restart);
	}

	[TestMethod]
	public void TheNextCheckAsksForAVersionNewerThanTheKnownUpdate()
	{
		KnownUpdate[] updates = [Staged, new KnownUpdate.Available(Newer)];
		foreach (var known in updates)
		{
			Expect(
				Idle(known: known), new UpdateEvent.Due(Now), In(new UpdateState.Checking(), known),
				new UpdateEffect.Schedule(Now + Every), new UpdateEffect.Check(Newer.Version));
		}
		// Staged, then a newer one: downloaded, the staged one offered until it is.
		Expect(
			In(new UpdateState.Checking(), Staged), new UpdateEvent.Checked(Now, Offer(Newest)),
			In(new UpdateState.Downloading(Newest), Staged), new UpdateEffect.Download(Newest));
		Assert.IsTrue(In(new UpdateState.Downloading(Newest), Staged).OffersRestart);
		Expect(In(new UpdateState.Downloading(Newest), Staged), new UpdateEvent.Downloaded(),
			Idle(known: new KnownUpdate.Staged(Newest)), new UpdateEffect.Forget());
	}

	[TestMethod]
	public void NothingNewerIsRememberedUnlessAnUpdateIsStaged()
	{
		var reading = new FeedReading.NotNewer();
		Expect(In(new UpdateState.Checking()), new UpdateEvent.Checked(Now, reading), Idle(), Remember);
		// Staged: the last check stays forgotten, so a launch of the old version checks at once.
		Expect(In(new UpdateState.Checking(), Staged), new UpdateEvent.Checked(Now, reading), Idle(known: Staged));
	}

	[TestMethod]
	public void AFailedCheckIsShownAndRetriedOnlyAtTheNextCheck()
	{
		var offline = new UpdateFailure.Unreachable(null);
		Expect(
			In(new UpdateState.Checking()), new UpdateEvent.CheckFailed(Now, offline), Idle(failure: offline), Remember);
		Expect(
			In(new UpdateState.Checking(), Staged), new UpdateEvent.CheckFailed(Now, offline),
			Idle(known: Staged, failure: offline));
		var notFound = new UpdateFailure.Unreachable(404);
		Expect(In(new UpdateState.Checking()), new UpdateEvent.CheckFailed(Now, notFound), Idle(failure: notFound),
			Remember);
		Expect(
			In(new UpdateState.Checking()),
			new UpdateEvent.Checked(Now, new FeedReading.Refused(FeedRefusal.OtherPackage)),
			Idle(failure: new UpdateFailure.Feed(FeedRefusal.OtherPackage)), Remember);
		// Nothing is retried before the next check, which clears the failure once it succeeds.
		var checking = Idle(failure: offline) with { State = new UpdateState.Checking() };
		Expect(Idle(failure: offline), new UpdateEvent.Due(Now), checking, CheckNow);
		Expect(checking, new UpdateEvent.Checked(Now, new FeedReading.NotNewer()), Idle(), Remember);
	}

	[TestMethod]
	public void AFailedDownloadIsShownRememberedAndKeepsTheKnownUpdate()
	{
		var failure = new UpdateFailure.Download(unchecked((int)0x800B0109));
		Expect(In(new UpdateState.Downloading(Newer)), new UpdateEvent.DownloadFailed(Now, failure.HResult),
			Idle(failure: failure), Remember);
		Expect(In(new UpdateState.Downloading(Newest), Staged), new UpdateEvent.DownloadFailed(Now, failure.HResult),
			Idle(known: Staged, failure: failure));
	}

	[TestMethod]
	public void RestartToUpdateOnlyWhileAnUpdateIsKnown()
	{
		Expect(Idle(known: Staged), new UpdateEvent.RestartAsked(), In(new UpdateState.Restarting(), Staged), Restart);
		Expect(Idle(), new UpdateEvent.RestartAsked(), Idle());
		Expect(In(new UpdateState.Restarting(), Staged), new UpdateEvent.RestartAsked(),
			In(new UpdateState.Restarting(), Staged));
		Assert.IsFalse(In(new UpdateState.Restarting(), Staged).OffersRestart);
		Assert.IsFalse(Idle().OffersRestart);
	}

	[TestMethod]
	public void RestartToUpdateAskedDuringOtherWorkWaitsForItsEnd()
	{
		var waitingCheck = In(new UpdateState.Checking(), Staged) with { RestartWaits = true };
		Expect(In(new UpdateState.Checking(), Staged), new UpdateEvent.RestartAsked(), waitingCheck);
		Assert.IsFalse(waitingCheck.OffersRestart);
		Expect(waitingCheck, new UpdateEvent.RestartAsked(), waitingCheck);
		// The check ends: the restart starts, whatever it found.
		var restarting = In(new UpdateState.Restarting(), Staged);
		Expect(waitingCheck, new UpdateEvent.Checked(Now, new FeedReading.NotNewer()), restarting, Restart);
		var offline = new UpdateFailure.Unreachable(null);
		Expect(waitingCheck, new UpdateEvent.CheckFailed(Now, offline), restarting with { Failure = offline }, Restart);
		// It found a newer one: the download first, then the restart.
		var waitingDownload = In(new UpdateState.Downloading(Newest), Staged) with { RestartWaits = true };
		Expect(waitingCheck, new UpdateEvent.Checked(Now, Offer(Newest)), waitingDownload,
			new UpdateEffect.Download(Newest));
		Expect(
			waitingDownload, new UpdateEvent.Downloaded(),
			In(new UpdateState.Restarting(), new KnownUpdate.Staged(Newest)), new UpdateEffect.Forget(), Restart);
		var failure = new UpdateFailure.Download(1);
		Expect(waitingDownload, new UpdateEvent.DownloadFailed(Now, 1), restarting with { Failure = failure }, Restart);
	}

	[TestMethod]
	public void AFailedRestartIsShownAndTheAppGoesOn()
	{
		var failure = new UpdateFailure.Restart(unchecked((int)0x80073CF0));
		var failed = Idle(known: Staged, failure: failure);
		Expect(In(new UpdateState.Restarting(), Staged), new UpdateEvent.RestartFailed(failure.HResult), failed);
		Assert.IsTrue(failed.OffersRestart, "Restart to Update is offered again");
	}

	[TestMethod]
	public void AResultOfNoWorkUnderWayChangesNothing()
	{
		var restarting = In(new UpdateState.Restarting(), Staged);
		UpdateEvent[] late =
		[
			new UpdateEvent.Checked(Now, Offer(Newest)), new UpdateEvent.CheckFailed(Now, new(null)),
			new UpdateEvent.Downloaded(), new UpdateEvent.DownloadFailed(Now, 1),
		];
		foreach (var @event in late) Expect(restarting, @event, restarting);
		Expect(Idle(), new UpdateEvent.Downloaded(), Idle());
		Expect(Idle(), new UpdateEvent.RestartFailed(1), Idle());
		Expect(In(new UpdateState.Checking()), new UpdateEvent.Downloaded(), In(new UpdateState.Checking()));
	}
}
