// The window's model of its page in one web view: what that web view hears, without WebView2 (`Pi/PageHost.cs` is the
// web view and tells this model every event), taken through the window's state machine (WindowState.cs), and what the
// web view does next (`IPageView`). It lives and dies with its web view: once closed (the window closed, or WebView2's
// browser process ended and the table made a new web view) it changes nothing more, its late events are dropped and its
// unfinished work ends quietly. The window's table outlives it: a web view whose browser ended hands the table and the
// effects still to run to the next one (`WindowStart`, the table's `Recreate`), which starts from them. Where the table
// makes no new web view at once (the web view noted gone: the fallback, signed out, measuring), the model stays, deaf
// to its dead web view, and takes the window's own events (a press, the measurement) until one needs a new web view.
//
// Everything that changes what the window shows is an event of the state machine, and everything the machine asks for
// is an effect this model runs (`Run`): asking the channel (`IPiChannel`) for the Pi's origin, the wait for a Pi, the
// loads and the reload, the sign-in's scripts (PageSignIn), the app's `hello`, a new web view. An effect that takes
// time brings its result back as an event, dropped once the model closed or a sign-in started since (each counts only
// in the sign-in that ran it). The model speaks the host bridge (ERNDL-1474) through the view, trusting the Pi the
// state names (`WindowState.TrustedOrigin`) and falling silent where the state says (`SpeaksBridge`: shown anyway); it
// takes the page's messages, follows the page's appearance, hands its answers about the pointer to the web view and
// reports a message that does not fit. It decides where the page may go (PageNavigation) and carries out nothing
// itself: the web view does what it returns. It never ends the app for a failure of the page or the Pi (ERNDL-1185):
// the table recovers once and then shows the fallback; only a failure in its own work, a bug, ends the app.
//
// How the model derives the table's events from WebView2's:
//
// - `NavigationStarting` of a new navigation (not a redirect, which carries the navigation's own id) is
//   `NavigationStarted`; `ContentLoading` is `Committed`, a document of the Pi if on the state's origin, no error page,
//   with a process (not a late commit of a navigation from before the page's process ended: RendererCalls), and not
//   the sign-in's document outside opening;
//   `NavigationCompleted` is `NavigationEnded`, after `CutOff` when it failed as if the Pi were gone and had committed
//   the document there. `Settled`: no navigation since the latest load may still commit (NavigationIds:
//   WebView2 ends every navigation it started, also a replaced one).
// - After each commit and end, the Pi is `Lost` when the table's `LostThePi` says so (the route's load failed or was
//   refused with no document of the Pi, or the document was cut off, with no navigation that may still commit).
// - WebView2 refusing a load at once is `LoadRefused`, the refused load as one that failed as if the Pi were gone.
// - `ProcessFailed` for the page's process is `Crashed`; for the browser's, the environment's `BrowserProcessExited`,
//   and a commit, a navigation's end, a page's message, the page's process's end, the first measurement, a call or a
//   script that failed, ran or was refused while the browser is gone (read from its process) are `BrowserGone`, once,
//   as are the person's press and the measurement then, taken after it.
// - The sign-in's document still loading 5 s after its load began is stopped (the macOS app's request timeout; WebView2
//   has none per navigation): its cancelled end is `NavigationEnded`.
// - The bridge's scripts: the latest `hello`'s that ran is `Delivered`, as is one still on its way as the bridge falls
//   silent; a failed one (a pointer's too) with values numbered from the latest `hello` on is `ScriptFailed`, heard on
//   a later turn (ScriptEnd); one before it is carried by that `hello`, and none from before a sign-in or the
//   bridge's falling silent counts.
// - `Slow` comes 8 s after the window entered `Loading` (or after a new web view started in it, unless it was slow
//   already), while it stays there.
// - The person's Reload and Sign in are `SignInStarted`, Show anyway is `ShowAnyway`, taken once the model started, or
//   whenever the table noted its web view gone (Reload or Sign in then makes the new one), and not while a browser's
//   end retires the model (the window holds a press then for the next web view: PressHold); Show anyway pressed between
//   a new document's `SourceChanged` and its commit shows nothing (the document it was offered for is going).
// - A `Route` (in `Lost`, `BrowserGone` and `SignInStarted`) is the path, query and fragment of the document the web
//   view shows (`IPageView.Address`), as written, when it is on the state's Pi and not under `/_pi-roam/` or `/_p4/`.
namespace Pi.Core;

/// <summary>What the window's model asks of its web view (WebView2 in the app, a stand-in in the tests).</summary>
public interface IPageView
{
	/// <summary>Whether WebView2's browser process ended, read from the process itself.</summary>
	bool BrowserGone { get; }

	/// <summary>
	/// The address of the document the web view shows, moves inside it included (none before the first); kept once the
	/// browser ended.
	/// </summary>
	string? Address { get; }

	/// <summary>The window shows <paramref name="state"/> (the cover in every state but shown).</summary>
	void Show(WindowState state);

	/// <summary>
	/// The bridge gives the values to documents on <paramref name="origin"/> only; to none while not signed in.
	/// </summary>
	void Trust(Uri? origin);

	/// <summary>
	/// Whether the bridge speaks to the page (<paramref name="speaks"/>): falling silent, it drops what still waits to
	/// go out, and sends nothing until it speaks again.
	/// </summary>
	void Speak(bool speaks);

	/// <summary>
	/// Sends the document there the app's <c>hello</c>, the current values with a new number, and tells the pointer that
	/// number: the number; none before any values, while not signed in or silent (nothing sent). How its script ended
	/// reaches <see cref="PageModel.ScriptFailed"/> or <see cref="PageModel.Delivered"/> on a later turn, never inside
	/// this call (ScriptEnd).
	/// </summary>
	long? SendHello();

	/// <summary>Gives the page the pointer again with a new number; its answers before count no more.</summary>
	void GiveAgain();

	/// <summary>The page answered about the pointer with <paramref name="answer"/>.</summary>
	void Answered(PageMessage.Pointer answer);

	/// <summary>The page's light or dark preference is <paramref name="preference"/>: the window follows it.</summary>
	void Follow(Appearance preference);

	/// <summary>The page sent a message the bridge names that does not fit, <paramref name="why"/>: logged.</summary>
	void Report(string why);

	/// <summary>Loads the address <paramref name="address"/> in the web view; throws when WebView2 refuses it.</summary>
	void Navigate(string address);

	/// <summary>Reloads the document there; throws when WebView2 refuses it.</summary>
	void Reload();

	/// <summary>Stops the navigations under way: each ends, cancelled.</summary>
	void Stop();

	/// <summary>
	/// Runs the async <paramref name="script"/> in the document there and awaits it (PageScript): the text it answered;
	/// throws when it threw, answered no text, or the document went away meanwhile.
	/// </summary>
	Task<string> EvaluateAsync(string script);

	/// <summary>
	/// This web view is done (its browser process ended, and the table needs a new one): the window makes another, which
	/// starts from <paramref name="next"/>.
	/// </summary>
	void Gone(WindowStart next);

	/// <summary>
	/// A failure in the model's own work (a bug, never the page's or the Pi's): the app ends with
	/// <paramref name="error"/>, logged, at once (never thrown into a WebView2 event handler, which takes a throw as an
	/// error code and goes on).
	/// </summary>
	void EndApp(Exception error);
}

/// <summary>
/// The model's times, on <paramref name="Clock"/>: <paramref name="AskAgain"/>, how long it waits before it asks the
/// channel again while no Pi answers; <paramref name="OpenFor"/>, how long the sign-in's document may take to load
/// before it is stopped (the macOS app's request timeout: WebView2 has none per navigation);
/// <paramref name="SlowAfter"/>, how long a page may take to say ready before the cover offers Reload and Show anyway.
/// </summary>
public sealed record PageTimes(TimeSpan AskAgain, TimeSpan OpenFor, TimeSpan SlowAfter, TimeProvider Clock)
{
	/// <summary>The app's: a second, 5 s, 8 s (ERNDL-1474, ERNDL-1185), on the system's clock.</summary>
	public static readonly PageTimes App =
		new(TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(8), TimeProvider.System);
}

/// <summary>The window's model of the page in one web view.</summary>
/// <param name="channel">The channel to the Pi.</param>
/// <param name="view">The web view.</param>
/// <param name="start">
/// Where it starts: a window just opened, or the table a web view before this one handed over.
/// </param>
/// <param name="times">How long it waits for what (<see cref="PageTimes.App"/> in the app).</param>
public sealed class PageModel(IPiChannel channel, IPageView view, WindowStart start, PageTimes times)
{
	readonly CancellationTokenSource closed = new();

	readonly NavigationIds navigations = new();

	/// <summary>The sign-in's calls into the page's process, failed by its end (RendererCalls).</summary>
	readonly RendererCalls calls = new();

	/// <summary>
	/// Whether the model started: the measurement and the person's presses are taken only from then on, but in a model
	/// whose web view the table noted gone, which takes them started or not; before it only the browser's end reaches
	/// the table (one that ended while the web view started).
	/// </summary>
	bool started;

	/// <summary>Whether the window has its safe areas: the route loads only then.</summary>
	bool measured;

	/// <summary>How many sign-ins started: an effect's result counts only in the sign-in that ran it.</summary>
	int signIns;

	/// <summary>
	/// How many times the window entered or left loading: the 8 s count only for the stay they started in.
	/// </summary>
	int loadings;

	/// <summary>
	/// The number of the latest <c>hello</c> the model sent: none before the first, since a sign-in started, or once the
	/// bridge fell silent, so no script's outcome from before counts.
	/// </summary>
	long? lastHello;

	/// <summary>Whether the latest <c>hello</c>'s script may still run or fail.</summary>
	bool helloOnItsWay;

	/// <summary>
	/// How many loads the model began: a refusal, and the sign-in's document's 5 s, count only for the latest (one may
	/// begin inside another).
	/// </summary>
	int loads;

	/// <summary>
	/// Whether the document there is being replaced: a new one's address is set, its commit not heard yet (WebView2
	/// raises `SourceChanged` before `ContentLoading`).
	/// </summary>
	bool replacing;

	/// <summary>Whether the browser's end was taken (<see cref="BrowserExited"/>).</summary>
	bool browserEnded;

	/// <summary>The Pi the bridge was told to trust last.</summary>
	Uri? trusted;

	/// <summary>Whether the bridge was told last to speak.</summary>
	bool speaks = true;

	/// <summary>The window's table: changed only through <see cref="Handle"/>.</summary>
	public WindowMachine Machine { get; private set; } = start.Machine;

	/// <summary>What the window shows.</summary>
	public WindowState State => Machine.State;

	/// <summary>Whether the model is closed: nothing it still hears or does changes the window.</summary>
	public bool Closed => closed.IsCancellationRequested;

	/// <summary>
	/// Whether the model hears nothing more of its web view: closed, or its browser's end taken, whose row either
	/// retires it or notes the web view gone (an event raised inside that row's own calls into the view must not
	/// change what it decides). The window's own events still reach a model whose web view is noted gone
	/// (<see cref="TakesWindowEvents"/>).
	/// </summary>
	bool Quiet => Closed || browserEnded;

	/// <summary>
	/// Whether the window's own events (the person's presses, the measurement) reach the table now: the model started
	/// and not closed. A browser found gone is taken first: its row either retires the model (a press then is the next
	/// web view's: the window holds it, PressHold) or notes the web view gone, and the table then takes them, started
	/// or not (its browser may end while it starts), to make the next one when it needs it
	/// (<see cref="WindowMachine.WebViewGone"/>).
	/// </summary>
	bool TakesWindowEvents()
	{
		if (Closed) return false;
		Done();
		return !Closed && (browserEnded ? Machine.WebViewGone : started);
	}

	/// <summary>
	/// The web view is ready: the bridge trusts what the state names, the effects the window starts with run (a window
	/// just opened asks the channel), and a measurement made before is taken.
	/// </summary>
	public void Start()
	{
		// Its browser's end taken while it started: the end's row decided; nothing of the start runs in the dead web
		// view.
		if (Quiet || started) return;
		started = true;
		Tell();
		if (Quiet) return;
		// Started in loading (a web view replaced), the 8 s count anew: the timer of the web view gone went with it.
		if (State is WindowState.Loading { Slow: false }) Watch(SlowAsync(loadings));
		RunAll(start.Effects, endedBefore: false);
		if (measured && TakesWindowEvents()) Handle(new WindowEvent.Measured());
	}

	/// <summary>The window has its safe areas (the first time loads the route if the window waited for them).</summary>
	public void Measured()
	{
		if (Closed || measured) return;
		measured = true;
		if (TakesWindowEvents()) Handle(new WindowEvent.Measured());
	}

	/// <summary>
	/// The person pressed Reload (on the fallback or a slow cover) or Sign in (signed out): the window signs in with the
	/// kept sign-in and loads the page's route: whether it took the press (<see cref="TakesWindowEvents"/>).
	/// </summary>
	public bool SignIn()
	{
		if (!TakesWindowEvents()) return false;
		Handle(new WindowEvent.SignInStarted(AddressRoute));
		return true;
	}

	/// <summary>
	/// The person pressed Show anyway: the page there, without the bridge until its next <c>hello</c>; whether it took
	/// the press. One pressed while the document it was offered for is being replaced (the next one's commit not heard
	/// yet) is spent showing nothing.
	/// </summary>
	public bool ShowAnyway()
	{
		if (!TakesWindowEvents()) return false;
		if (!replacing) Handle(new WindowEvent.ShowAnyway());
		return true;
	}

	/// <summary>
	/// The web view's address changed: to a new document's (<paramref name="newDocument"/>), whose commit follows, or
	/// within the one there.
	/// </summary>
	public void SourceChanged(bool newDocument)
	{
		if (!Quiet && newDocument) replacing = true;
	}

	/// <summary>
	/// What the window does with the navigation <paramref name="id"/> of the top-level document to
	/// <paramref name="uri"/>, which <paramref name="cause"/> started (PageNavigation); one it loads is the latest,
	/// unless it is a redirect: WebView2 raises one with the navigation's own id, and a navigation replaced before must
	/// not become the latest again.
	/// </summary>
	public Navigation NavigationStarting(ulong id, string uri, NavigationCause cause)
	{
		if (Quiet) return new Navigation.Cancel();
		var decision = PageNavigation.Decide(State, uri, cause);
		if (decision is not Navigation.Allow || cause.Redirected) return decision;
		navigations.Started(id);
		calls.NavigationStarted(id);
		Handle(new WindowEvent.NavigationStarted());
		return decision;
	}

	/// <summary>
	/// What the window does with a link for a new window to <paramref name="uri"/>; <paramref name="userInitiated"/>: a
	/// person's gesture opened it (PageNavigation).
	/// </summary>
	public Navigation NewWindow(string uri, bool userInitiated) =>
		Quiet ? new Navigation.Cancel() : PageNavigation.DecideNewWindow(State, uri, userInitiated);

	/// <summary>
	/// The navigation <paramref name="id"/> committed a new document at <paramref name="uri"/> (WebView2's error page if
	/// <paramref name="errorPage"/>): it is covered and asked with the app's <c>hello</c>, and shown once it said ready
	/// with that number or a later one (kept while a navigation may still commit). The last navigation that could
	/// still commit having committed, the window may have lost the Pi.
	/// </summary>
	public void ContentLoading(ulong id, bool errorPage, string uri)
	{
		// The browser gone, its document is none (nor a sign the Pi is lost).
		if (Done()) return;
		replacing = false;
		navigations.Committed(id);
		calls.DocumentCommitted(id);
		// A document of the Pi: on its origin, no error page (WebView2's never says ready, nor does an `about:` page,
		// which the window lets load), with a process (a navigation from before the page's process ended may commit
		// after it: RendererCalls), and no sign-in's document but while opening it (a late one, its load's stop
		// refused, is no page to show).
		bool document = !errorPage && PiOrigin.Contains(uri, State.Pi) && calls.Live &&
			(State is WindowState.Opening || !PageSignIn.Is(uri, State.Pi!));
		Handle(new WindowEvent.Committed(document, navigations.Settled));
		// The last navigation that could still commit did, with no document of the Pi (an `about:` page) after the latest
		// had failed: the window decides now, not at its end, which may come late.
		LoseThePi();
	}

	/// <summary>
	/// The navigation <paramref name="id"/> ended; <paramref name="unreachable"/>: it failed as if the Pi were gone (not
	/// a load the page or the app cancelled, not an HTTP error).
	/// </summary>
	public void NavigationCompleted(ulong id, bool unreachable)
	{
		// The browser gone ends every navigation: its end, never a Pi gone (a sign-in's document that never came).
		if (Done()) return;
		navigations.Ended(id);
		// None may still commit: a new document whose address was set and that did not commit is not coming.
		if (navigations.Settled) replacing = false;
		calls.NavigationEnded(id);
		// Also for a replaced navigation: it may be the one that committed the document there.
		if (unreachable && navigations.Failed(id)) Handle(new WindowEvent.CutOff());
		// The wait ends once no navigation may still commit: also after a commit, which may have ended it already (then
		// nothing changes), and for a navigation within the document, which commits nothing.
		Handle(new WindowEvent.NavigationEnded(navigations.Settled));
		LoseThePi();
	}

	/// <summary>
	/// The Pi is lost if the table says so (<see cref="WindowMachine.LostThePi"/>), after a navigation's commit or end,
	/// or a refused load.
	/// </summary>
	void LoseThePi()
	{
		if (!Quiet && WindowMachine.LostThePi(State, navigations)) Handle(new WindowEvent.Lost(AddressRoute));
	}

	/// <summary>
	/// A message the top-level document at <paramref name="source"/> posted as <paramref name="json"/>: taken from the
	/// Pi the window is signed in to only, and as the bridge has it (PageReading).
	/// </summary>
	public void Message(string source, string json)
	{
		// A message heard after the browser ended changes nothing: the page went with it (its `ready` would show
		// nothing, its `signedOut` sign nothing out).
		if (Done()) return;
		switch (PageReading.Admit(source, json, State.TrustedOrigin))
		{
			case PageReading.Take { Message: PageMessage.Hello hello }:
				view.Follow(hello.Appearance);
				Handle(new WindowEvent.Hello());
				break;
			case PageReading.Take { Message: PageMessage.Ready ready }:
				Handle(new WindowEvent.Ready(ready.Sequence));
				break;
			case PageReading.Take { Message: PageMessage.AppearanceChanged changed }:
				view.Follow(changed.Preference);
				break;
			case PageReading.Take { Message: PageMessage.Bye }:
				Handle(new WindowEvent.Bye());
				break;
			case PageReading.Take { Message: PageMessage.Pointer answer }:
				// Silent, the app asked nothing (shown anyway): an answer counts for nothing.
				if (State.SpeaksBridge) view.Answered(answer);
				break;
			case PageReading.Take { Message: PageMessage.SignedOut signedOut }:
				// Told by number, as `ready`. During a navigation away (the document there being replaced among it) the
				// table keeps it until the navigation ends: a commit drops it, an end without one applies it.
				Handle(new WindowEvent.SignedOut(signedOut.Sequence));
				break;
			case PageReading.Foreign:
				Handle(new WindowEvent.ForeignHello());
				break;
			case PageReading.Report report:
				view.Report(report.Why);
				break;
			default:
				// A route, a drag or a download (capabilities the app does not speak: `fileDrag` waits for the window to
				// carry a drag out of the page to another app), or a message ignored quietly.
				break;
		}
	}

	/// <summary>
	/// The page's process ended: the table reloads the page in place once. While a sign-in is under way it goes on (its
	/// document's navigation fails, or its script: RendererCalls fails a script waiting when the process ends, and any
	/// asked for until a new document commits).
	/// </summary>
	public void RendererExited()
	{
		// The browser gone ends the page's process too: one recovery.
		if (Done()) return;
		calls.ProcessEnded();
		Handle(new WindowEvent.Crashed());
	}

	/// <summary>
	/// WebView2's browser process ended: the table makes a new web view at once (<c>Recreate</c>) or notes it gone for
	/// the next need; taken once.
	/// </summary>
	public void BrowserExited()
	{
		if (Quiet) return;
		var route = AddressRoute;
		// Taken before its transition: an event about the same end heard inside it (the view's calls) is no second.
		browserEnded = true;
		Handle(new WindowEvent.BrowserGone(route));
	}

	/// <summary>
	/// The bridge's script with the values numbered <paramref name="number"/> failed: the browser gone, it is
	/// <c>BrowserGone</c>; else one from the latest <c>hello</c> on is the table's <c>ScriptFailed</c>, and an earlier
	/// one is carried by that <c>hello</c>.
	/// </summary>
	public void ScriptFailed(long number)
	{
		if (Done()) return;
		if (number == lastHello) helloOnItsWay = false;
		if (number >= lastHello) Handle(new WindowEvent.ScriptFailed());
	}

	/// <summary>
	/// The bridge's <c>hello</c> numbered <paramref name="number"/> ran (or went nowhere, which only one from before a
	/// sign-in, the bridge's falling silent or a change of the Pi trusted does): the browser gone, it is
	/// <c>BrowserGone</c>; else <c>Delivered</c> for the latest.
	/// </summary>
	public void Delivered(long number)
	{
		if (Done() || number != lastHello) return;
		helloOnItsWay = false;
		Handle(new WindowEvent.Delivered());
	}

	/// <summary>
	/// The route of the document the web view shows (not the table's last known one): its path, query and fragment, if
	/// it is on the state's Pi and the window may load it again (<see cref="WindowMachine.Known"/>: none under
	/// <c>/_pi-roam/</c> or <c>/_p4/</c>, a page of Pi Roam's own steps, which a recovery never loads again); none once
	/// the browser ended (the end learned its route, and a late address of the dead web view is none).
	/// </summary>
	string? AddressRoute => !browserEnded && view.Address is { } address && PiOrigin.Contains(address, State.Pi)
		? WindowMachine.Known(PiOrigin.Route(address))
		: null;

	/// <summary>
	/// Runs <paramref name="task"/>, which nobody awaits, to its end; a failure ends the app (Unawaited).
	/// </summary>
	void Watch(Task task) => Unawaited.Run(task, End);

	/// <summary>The app ends with <paramref name="error"/>; this model does nothing more meanwhile.</summary>
	void End(Exception error)
	{
		closed.Cancel();
		view.EndApp(error);
	}

	/// <summary>Closes the model: nothing it still does or hears changes the window from now on.</summary>
	public void Close() => closed.Cancel();

	/// <summary>
	/// Takes <paramref name="event"/> through the window's state machine, tells the bridge and the window what the new
	/// state says, and runs the effects: those after a <c>Recreate</c> in the next web view.
	/// </summary>
	void Handle(WindowEvent @event)
	{
		bool endedBefore = browserEnded;
		var before = State;
		var (next, effects) = Machine.Take(@event);
		// A sign-in starts: the results of the effects of the one before count no more, nor do its scripts' outcomes.
		if (next.State.SigningIn && !before.SigningIn)
		{
			signIns++;
			ForgetScripts();
		}
		Machine = next;
		if (State is WindowState.Shown) navigations.DocumentShown();
		// A reload of the page (the page's process ended) starts now: no navigation from before counts any more, also
		// one ending inside the row's calls before the reload (a sign-in under way, or the fallback, keeps its own).
		foreach (var effect in effects)
		{
			if (effect is not WindowEffect.Reload) continue;
			navigations.Forget();
			break;
		}
		if ((State is WindowState.Loading) != (before is WindowState.Loading))
		{
			loadings++;
			if (State is WindowState.Loading) Watch(SlowAsync(loadings));
		}
		Tell();
		RunAll(effects, endedBefore);
	}

	/// <summary>
	/// Runs <paramref name="effects"/> in order: those after a <c>Recreate</c> in the next web view. A load refused at
	/// once (or the browser found gone) ends the row: the rest were for what it was to load. Whether the browser's end
	/// was taken already when the row began: <paramref name="endedBefore"/>.
	/// </summary>
	void RunAll(IReadOnlyList<WindowEffect> effects, bool endedBefore)
	{
		// A row begun before the browser's end (<paramref name="endedBefore"/>: taken when the row began), which a call
		// of its own heard (telling the window, an effect): the end's row decided, and the rest of this one would run in
		// the dead web view. A row begun after it (the end's own, a press's) runs.
		for (int index = 0; index < effects.Count; index++)
		{
			if (Closed || (browserEnded && !endedBefore)) return;
			if (effects[index] is WindowEffect.Recreate)
			{
				Retire([.. effects.Skip(index + 1)]);
				return;
			}
			if (!Run(effects[index])) return;
		}
	}

	/// <summary>
	/// Tells the bridge the Pi it trusts and whether it speaks, each only when it changed (telling it again drops the
	/// scripts it has queued: WebViewBridge), and the window what it shows.
	/// </summary>
	void Tell()
	{
		// The browser gone, the bridge trusts no Pi: nothing goes into the dead web view (a resize's values).
		var trust = browserEnded ? null : State.TrustedOrigin;
		if (trust != trusted)
		{
			trusted = trust;
			view.Trust(trusted);
		}
		if (State.SpeaksBridge != speaks)
		{
			speaks = State.SpeaksBridge;
			view.Speak(speaks);
			// Falling silent, the bridge drops the latest hello still to go out, so it can no longer fail, and nothing
			// sent before counts any more (as the macOS app's bridge): the table takes `Delivered` here, inside the
			// transition that fell silent (no row that does has effects after it).
			if (!speaks) Silenced();
		}
		view.Show(State);
	}

	/// <summary>
	/// The bridge fell silent: the latest <c>hello</c> on its way is <c>Delivered</c> now, and no outcome from before
	/// counts.
	/// </summary>
	void Silenced()
	{
		bool owed = helloOnItsWay;
		ForgetScripts();
		if (owed) Handle(new WindowEvent.Delivered());
	}

	/// <summary>No outcome of a script sent before counts any more: none is on its way.</summary>
	void ForgetScripts()
	{
		lastHello = null;
		helloOnItsWay = false;
	}

	/// <summary>
	/// The web view is done: this model is closed, so the work it still has under way ends quietly, and the window
	/// makes a new web view, which runs <paramref name="effects"/> first.
	/// </summary>
	void Retire(IReadOnlyList<WindowEffect> effects)
	{
		closed.Cancel();
		view.Gone(new WindowStart(Machine, effects));
	}

	/// <summary>
	/// Runs <paramref name="effect"/>: an effect that takes time brings its result back as an event, through
	/// <see cref="Handle"/>, unless the model closed or a sign-in started since. False: a load refused at once.
	/// </summary>
	bool Run(WindowEffect effect)
	{
		switch (effect)
		{
			case WindowEffect.Ask:
				Watch(AskAsync(signIns));
				break;
			case WindowEffect.Wait:
				Watch(WaitAsync(signIns));
				break;
			case WindowEffect.Open open:
				if (!Load(() => view.Navigate(PageSignIn.Address(open.Origin)))) return false;
				Watch(StopOpenAsync(loads));
				break;
			case WindowEffect.Check check:
				Watch(CheckAsync(check.Origin, signIns));
				break;
			case WindowEffect.Redeem redeem:
				Watch(RedeemAsync(redeem.Origin, signIns));
				break;
			case WindowEffect.Load load:
				return Load(() => view.Navigate(Address(load.Origin, load.Route)));
			case WindowEffect.Reload reload:
				// In place only on a page of the Pi: after a crash before the route's document committed, the address is
				// still the sign-in's, whose load the navigation decider cancels now.
				return Load(
					AddressRoute is null ? () => view.Navigate(Address(reload.Origin, reload.Route)) : view.Reload);
			case WindowEffect.Hello:
				var said = view.SendHello();
				// The browser's end heard inside the call: the end's row decided (it may have retired this model).
				if (Quiet) return false;
				if (said is { } number)
				{
					// A hello sent inside this one's call (an event heard in it) is the latest: this one counts no more.
					if (number < lastHello) return true;
					lastHello = number;
					helloOnItsWay = true;
					Handle(new WindowEvent.Said(number));
				}
				else
				{
					// Nothing said cannot fail.
					Handle(new WindowEvent.Delivered());
				}
				break;
			case WindowEffect.GiveAgain:
				view.GiveAgain();
				break;
		}
		return true;
	}

	/// <summary>
	/// <paramref name="origin"/> with <paramref name="route"/> (a path with its query and fragment), on the origin
	/// whatever the route holds; the origin's root if that is none of its addresses.
	/// </summary>
	public static string Address(Uri origin, string route)
	{
		string root = new Uri(origin, "/").AbsoluteUri;
		string address = root.TrimEnd('/') + route;
		return route.StartsWith('/') && PiOrigin.Contains(address, origin) ? address : root;
	}

	/// <summary>
	/// A new load by <paramref name="navigate"/> (the sign-in's document, the route, a reload), whose navigations alone
	/// count from now on: refused at once because the browser ended, the browser is gone; else a refusal is the table's
	/// <c>LoadRefused</c>, a load that failed as if the Pi were gone.
	/// </summary>
	bool Load(Action navigate)
	{
		navigations.Forget();
		int load = ++loads;
		try
		{
			navigate();
			return true;
		}
		catch (Exception)
		{
			// WebView2 refused it (a trust boundary: whatever it threw).
		}
		// A load begun inside this one (the page's process's end heard in the call) is the window's now.
		if (load == loads) Refused();
		return false;
	}

	/// <summary>
	/// WebView2 refused a call at once: the browser gone, it is <c>BrowserGone</c>; else the table's
	/// <c>LoadRefused</c>, a load that failed as if the Pi were gone.
	/// </summary>
	void Refused()
	{
		// Retired meanwhile (the browser's end heard inside the call): the next web view goes on.
		if (Done()) return;
		navigations.Refused();
		Handle(new WindowEvent.LoadRefused());
		LoseThePi();
	}

	/// <summary>
	/// 8 s after the window entered loading (the stay <paramref name="loading"/>): <c>Slow</c> if it stayed.
	/// </summary>
	async Task SlowAsync(int loading)
	{
		if (await ElapsedAsync(times.SlowAfter) && !Quiet && loading == loadings) Handle(new WindowEvent.Slow());
	}

	/// <summary>Waits <paramref name="wait"/> on the model's clock: false once the model closed meanwhile.</summary>
	async Task<bool> ElapsedAsync(TimeSpan wait)
	{
		try
		{
			await Task.Delay(wait, times.Clock, closed.Token);
			return true;
		}
		catch (OperationCanceledException)
		{
			return false;
		}
	}

	/// <summary>
	/// Whether an effect of the sign-in <paramref name="signIn"/> still counts: the model open, and no sign-in since.
	/// </summary>
	bool Counts(int signIn) => !Quiet && signIn == signIns;

	/// <summary>Asks the channel for the Pi's origin: <c>Connected</c>, or <c>NoPi</c> when it throws.</summary>
	async Task AskAsync(int signIn)
	{
		WindowEvent answer;
		try
		{
			answer = new WindowEvent.Connected(await channel.ConnectAsync(closed.Token));
		}
		catch (Exception)
		{
			// No Pi answers yet (a trust boundary: whatever the channel met, its own timeout among it).
			answer = new WindowEvent.NoPi();
		}
		if (Counts(signIn)) Handle(answer);
	}

	/// <summary>Waits a second for a Pi: <c>Waited</c>.</summary>
	async Task WaitAsync(int signIn)
	{
		if (await ElapsedAsync(times.AskAgain) && Counts(signIn)) Handle(new WindowEvent.Waited());
	}

	/// <summary>
	/// 5 s after the sign-in's document's load <paramref name="open"/> began (the model's load of that number): still
	/// opening it, the load is stopped, and its end (cancelled) is the table's to take, as a document that never came,
	/// or one that came and was not done.
	/// </summary>
	async Task StopOpenAsync(int open)
	{
		if (!await ElapsedAsync(times.OpenFor) || Quiet || open != loads || State is not WindowState.Opening) return;
		try
		{
			view.Stop();
		}
		catch (Exception)
		{
			// WebView2 refused it (a trust boundary: whatever it threw): as a load refused, unless a later load began
			// inside the call (the sign-in's document ended and the route's load began).
			if (open == loads) Refused();
		}
	}

	/// <summary>
	/// Runs the sign-in's <paramref name="script"/> in the document there: what it answered; throws when it failed, also
	/// when the page's process is gone or ends while it waits (RendererCalls).
	/// </summary>
	Task<string> Evaluate(string script) => calls.RunAsync(() => view.EvaluateAsync(script));

	/// <summary>Checks the sign-in the web view keeps, in the sign-in's document: <c>Checked</c>.</summary>
	async Task CheckAsync(Uri origin, int signIn)
	{
		SignInCheck result;
		try
		{
			result = PageSignIn.Checked(await Evaluate(PageSignIn.Check(origin)));
		}
		catch (Exception)
		{
			// The document gone, the page's process gone (RendererCalls), the browser ended.
			result = SignInCheck.Failed;
		}
		if (Done()) return;
		if (Counts(signIn)) Handle(new WindowEvent.Checked(result, measured));
	}

	/// <summary>
	/// Asks the channel for an owner link and redeems it in the sign-in's document, keeping the sign-in:
	/// <c>Redeemed</c>.
	/// </summary>
	async Task RedeemAsync(Uri origin, int signIn)
	{
		Redemption result;
		try
		{
			var link = await channel.OwnerLinkAsync(closed.Token);
			if (!Counts(signIn)) return;
			// A link of another Pi (it moved to another origin meanwhile), or one without a token: no script, nothing
			// posted, and the window asks the channel anew after the wait.
			result = PageSignIn.Token(link, origin) is { } token
				? PageSignIn.Redeemed(await Evaluate(PageSignIn.Redeem(origin, link.AbsolutePath, token)))
				: Redemption.Failed;
		}
		catch (Exception)
		{
			// The channel gave no link (a trust boundary), the document gone, the browser ended.
			result = Redemption.Failed;
		}
		if (Done()) return;
		if (Counts(signIn)) Handle(new WindowEvent.Redeemed(result, measured));
	}

	/// <summary>
	/// Whether the model is done with what it hears: closed, or its browser ended (read from its process, before or
	/// after WebView2 says so), whose end it then takes as <c>BrowserGone</c>, once, so one end is one recovery, not a
	/// lost Pi, a crash or a failed script and then the browser.
	/// </summary>
	bool Done()
	{
		if (Quiet) return true;
		if (!view.BrowserGone) return false;
		BrowserExited();
		return true;
	}
}
