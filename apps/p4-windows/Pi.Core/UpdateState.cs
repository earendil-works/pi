// The app's updater as one state machine (ERNDL-1388; the design is ERNDL-1219, "Update"): a pure function from the
// updater as it is (`UpdateMachine`) and an event to the next and its effects, which `Pi/Updater.cs` runs. Windows does
// the work (MSIX): the app only decides when to ask it.
//
//   Idle         nothing under way; the next check is scheduled
//   Checking     the channel's `.appinstaller` is read (UpdateFeed)
//   Downloading  Windows stages a newer bundle (`AddPackageByUriAsync` with `DeferRegistrationWhenPackagesAreInUse`)
//   Restarting   Restart to Update: Windows ends the app, registers the new version and starts it again
//
// Beside the state, `Known`: an update this app can install, staged (installs when the app quits: Windows registers it
// at the next launch) or, with automatic download off, only available. Restart to Update is offered while one is
// known. One piece of work at a time: Restart to Update asked during a check or a download waits for its end (never
// two deployments at once, so no result is ever another's). `Failure`: the latest check, download or restart that
// failed, cleared by a later one that succeeds; nothing is retried before the next check. The window says only a
// failed Restart to Update (the person asked for it); the others wait for Settings (ERNDL-1233).
//
// The schedule (owner, 2026-12-02): a check at launch when the last one is 4 h old or more (or none was made, or the
// clock went back past it), then one every 4 h from then on; one at a time, so a check that falls due while another
// check, a download or a restart is under way is skipped. A check is remembered as the last when it ends with nothing
// to download (nothing newer, a failure, an update made known) or its download failed; never while an update is
// staged: the download that staged it forgets the last check, so every launch until the update is installed checks at
// once and offers Restart to Update again. That launch can be the old version's: Windows registers the staged version
// at a launch only once no process of the package runs, and the app's WebView2 processes carry its identity a moment
// longer than the app (measured: 0.2 to 0.3 s), so a launch right after a quit starts the old version.
namespace Pi.Core;

/// <summary>
/// The updater: <paramref name="State"/>, the work under way; <paramref name="Known"/>, an update ready to install;
/// <paramref name="Failure"/>, the latest step that failed; <paramref name="Current"/>, the running version;
/// <paramref name="AutoDownload"/>, whether a newer version found is downloaded at once (the setting is ERNDL-1233's).
/// </summary>
public sealed record UpdateMachine(
	UpdateState State, KnownUpdate? Known, UpdateFailure? Failure, PackageVersion Current, bool AutoDownload)
{
	/// <summary>How often the app checks.</summary>
	public static readonly TimeSpan Every = TimeSpan.FromHours(4);

	/// <summary>The updater of the app running <paramref name="current"/>, before its launch.</summary>
	public static UpdateMachine Start(PackageVersion current, bool autoDownload) =>
		new(new UpdateState.Idle(), null, null, current, autoDownload);

	/// <summary>Restart to Update was asked during a check or a download: it starts when that work ends.</summary>
	public bool RestartWaits { get; init; }

	/// <summary>
	/// Whether Restart to Update is offered: an update is known, and no restart is under way or waiting.
	/// </summary>
	public bool OffersRestart => Known is not null && State is not UpdateState.Restarting && !RestartWaits;

	/// <summary>The updater after <paramref name="event"/>, and what the app does for it.</summary>
	public (UpdateMachine Next, IReadOnlyList<UpdateEffect> Effects) Take(UpdateEvent @event)
	{
		var (next, effects) = Transition(@event);
		// The work Restart to Update waited for ended.
		if (next is { RestartWaits: true, State: UpdateState.Idle })
			return (next with { State = new UpdateState.Restarting(), RestartWaits = false },
				[.. effects, new UpdateEffect.Restart()]);
		return (next, effects);
	}

	(UpdateMachine, IReadOnlyList<UpdateEffect>) Transition(UpdateEvent @event) => (@event, State) switch
	{
		(UpdateEvent.Launched launched, UpdateState.Idle) => Launch(launched),
		(UpdateEvent.Due due, UpdateState.Idle) => CheckNow(due.Now),
		// One check at a time: skipped, the next one in 4 h.
		(UpdateEvent.Due due, _) => (this, [new UpdateEffect.Schedule(due.Now + Every)]),
		(UpdateEvent.Checked check, UpdateState.Checking) => Read(check),
		(UpdateEvent.CheckFailed failed, UpdateState.Checking) => (
			this with { State = new UpdateState.Idle(), Failure = failed.Failure }, Ended(failed.Now)),
		(UpdateEvent.Downloaded, UpdateState.Downloading downloading) => (
			this with
			{
				State = new UpdateState.Idle(),
				Known = new KnownUpdate.Staged(downloading.Offer),
				Failure = null,
			},
			[new UpdateEffect.Forget()]),
		(UpdateEvent.DownloadFailed failed, UpdateState.Downloading) => (
			this with { State = new UpdateState.Idle(), Failure = new UpdateFailure.Download(failed.HResult) },
			Ended(failed.Now)),
		(UpdateEvent.RestartAsked, UpdateState.Idle) when OffersRestart => (
			this with { State = new UpdateState.Restarting() }, [new UpdateEffect.Restart()]),
		(UpdateEvent.RestartAsked, UpdateState.Checking or UpdateState.Downloading) when OffersRestart => (
			this with { RestartWaits = true }, []),
		(UpdateEvent.RestartFailed failed, UpdateState.Restarting) => (
			this with { State = new UpdateState.Idle(), Failure = new UpdateFailure.Restart(failed.HResult) }, []),
		// A second launch, a result of no work under way, Restart to Update with none known or asked already.
		_ => (this, []),
	};

	/// <summary>At launch: a check now when it is due, else the next one at its time.</summary>
	(UpdateMachine, IReadOnlyList<UpdateEffect>) Launch(UpdateEvent.Launched launched) =>
		launched.LastCheck is { } last && last <= launched.Now && launched.Now - last < Every
			? (this, [new UpdateEffect.Schedule(last + Every)])
			: CheckNow(launched.Now);

	/// <summary>A check now, and the next one 4 h later.</summary>
	(UpdateMachine, IReadOnlyList<UpdateEffect>) CheckNow(DateTimeOffset now) => (
		this with { State = new UpdateState.Checking() },
		[new UpdateEffect.Schedule(now + Every), new UpdateEffect.Check(Known?.Offer.Version ?? Current)]);

	/// <summary>A check's reading: a newer version downloaded or made known, or nothing to do, or the failure.</summary>
	(UpdateMachine, IReadOnlyList<UpdateEffect>) Read(UpdateEvent.Checked check) => check.Reading switch
	{
		FeedReading.Offer offer when AutoDownload => (
			this with { State = new UpdateState.Downloading(Offered(offer)), Failure = null },
			[new UpdateEffect.Download(Offered(offer))]),
		FeedReading.Offer offer => (
			this with
			{
				State = new UpdateState.Idle(),
				Known = new KnownUpdate.Available(Offered(offer)),
				Failure = null,
			},
			Ended(check.Now)),
		FeedReading.NotNewer => (this with { State = new UpdateState.Idle(), Failure = null }, Ended(check.Now)),
		FeedReading.Refused refused => (
			this with { State = new UpdateState.Idle(), Failure = new UpdateFailure.Feed(refused.Reason) },
			Ended(check.Now)),
		_ => throw new ArgumentOutOfRangeException(nameof(check)),
	};

	/// <summary>
	/// A check that ended at <paramref name="now"/> is the last, unless an update is staged (the next launch checks).
	/// </summary>
	IReadOnlyList<UpdateEffect> Ended(DateTimeOffset now) =>
		Known is KnownUpdate.Staged ? [] : [new UpdateEffect.Remember(now)];

	static UpdateOffer Offered(FeedReading.Offer offer) => new(offer.Version, offer.Bundle);
}

/// <summary>A version the feed offers, and its bundle's address.</summary>
public sealed record UpdateOffer(PackageVersion Version, Uri Bundle);

/// <summary>The work the updater has under way.</summary>
public abstract record UpdateState
{
	/// <summary>Nothing under way; the next check is scheduled.</summary>
	public sealed record Idle : UpdateState;

	/// <summary>The channel's feed is read.</summary>
	public sealed record Checking : UpdateState;

	/// <summary>Windows stages <paramref name="Offer"/>'s bundle, to register it at the next launch.</summary>
	public sealed record Downloading(UpdateOffer Offer) : UpdateState;

	/// <summary>Restart to Update: Windows ends the app, registers the new version and starts it again.</summary>
	public sealed record Restarting : UpdateState;
}

/// <summary>An update this app can install.</summary>
public abstract record KnownUpdate(UpdateOffer Offer)
{
	/// <summary>Downloaded and staged: Windows registers it when the app next starts.</summary>
	public sealed record Staged(UpdateOffer Offer) : KnownUpdate(Offer);

	/// <summary>Found with automatic download off: Restart to Update downloads and installs it.</summary>
	public sealed record Available(UpdateOffer Offer) : KnownUpdate(Offer);
}

/// <summary>
/// A step of the updater that failed; the app stays on its version (a failed check or download is tried again at the
/// next check, a failed restart offers Restart to Update again).
/// </summary>
public abstract record UpdateFailure
{
	/// <summary>
	/// The feed, or the ranges of its bundle that name the bundle's identity, could not be read: no network, no answer
	/// in time, or an HTTP <paramref name="Status"/> other than 200 (206 for a range, exactly the bytes asked for).
	/// </summary>
	public sealed record Unreachable(int? Status) : UpdateFailure;

	/// <summary>The feed was read and refused (UpdateFeed).</summary>
	public sealed record Feed(FeedRefusal Reason) : UpdateFailure;

	/// <summary>Windows did not stage the bundle (another signer, a broken download): its error.</summary>
	public sealed record Download(int HResult) : UpdateFailure;

	/// <summary>Windows did not install the update at Restart to Update: its error.</summary>
	public sealed record Restart(int HResult) : UpdateFailure;
}

/// <summary>What happens to the updater.</summary>
public abstract record UpdateEvent
{
	/// <summary>
	/// The app started at <paramref name="Now"/>; the last check ended at <paramref name="LastCheck"/>.
	/// </summary>
	public sealed record Launched(DateTimeOffset Now, DateTimeOffset? LastCheck) : UpdateEvent;

	/// <summary>The scheduled check's time came.</summary>
	public sealed record Due(DateTimeOffset Now) : UpdateEvent;

	/// <summary>The feed was read at <paramref name="Now"/>.</summary>
	public sealed record Checked(DateTimeOffset Now, FeedReading Reading) : UpdateEvent;

	/// <summary>The feed could not be read at <paramref name="Now"/>.</summary>
	public sealed record CheckFailed(DateTimeOffset Now, UpdateFailure.Unreachable Failure) : UpdateEvent;

	/// <summary>Windows staged the bundle.</summary>
	public sealed record Downloaded : UpdateEvent;

	/// <summary>Windows did not stage the bundle; the attempt ended at <paramref name="Now"/>.</summary>
	public sealed record DownloadFailed(DateTimeOffset Now, int HResult) : UpdateEvent;

	/// <summary>The person clicked Restart to Update.</summary>
	public sealed record RestartAsked : UpdateEvent;

	/// <summary>Windows did not install the update and the app goes on.</summary>
	public sealed record RestartFailed(int HResult) : UpdateEvent;
}

/// <summary>What the app does for the updater.</summary>
public abstract record UpdateEffect
{
	/// <summary>
	/// Read the channel's feed, offering what is newer than <paramref name="NewerThan"/>; then <c>Checked</c> or
	/// <c>CheckFailed</c>.
	/// </summary>
	public sealed record Check(PackageVersion NewerThan) : UpdateEffect;

	/// <summary>Keep <paramref name="At"/> as the last check, across launches.</summary>
	public sealed record Remember(DateTimeOffset At) : UpdateEffect;

	/// <summary>Forget the last check: the next launch checks at once.</summary>
	public sealed record Forget : UpdateEffect;

	/// <summary>Replace the scheduled check with one at <paramref name="At"/>, then <c>Due</c>.</summary>
	public sealed record Schedule(DateTimeOffset At) : UpdateEffect;

	/// <summary>
	/// Have Windows stage <paramref name="Offer"/>'s bundle, registered at the next launch; then <c>Downloaded</c> or
	/// <c>DownloadFailed</c>.
	/// </summary>
	public sealed record Download(UpdateOffer Offer) : UpdateEffect;

	/// <summary>
	/// Restart to Update: have Windows restart the app with <c>--updated</c> once it ended it, then install the
	/// channel's feed with the app ended; <c>RestartFailed</c> when the app goes on.
	/// </summary>
	public sealed record Restart : UpdateEffect;
}
