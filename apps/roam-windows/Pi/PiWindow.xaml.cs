// The window: the page's web view (PageHost.cs) fills it and the app's content extends into the title bar, so the
// system's caption buttons float over the page at the trailing edge (and with them Snap Layouts). The window measures
// them and hands the page its safe areas; it follows the cursor (CursorWatch.cs) and gives the page the pointer in the
// titlebar area, and where the page answers that the window may drag, that point is the window's caption, where Windows
// drags, snaps and opens the system menu; while the cover is up, the whole titlebar area is (TitlebarLayout and
// PagePointer in Pi.Core). F11 puts the window in full screen: no caption buttons, the whole top edge the page's. The
// text scale and the window's rasterization scale are followed live (TitlebarLayout, "Lengths"). The window's colours
// follow the page's light or dark preference (`system`: Windows').
//
// Nothing flashes: the window's own surface, XAML's background, the cover and WebView2's own background are the page's
// background colour, the window is cloaked until XAML drew its first frame (FirstFrame.cs), and the cover stays over
// the page until the page said it is ready (a frame of it on screen), again for each new document: the only way the
// cover goes by itself (Show anyway is the person's choice). Under the cover the window says what it waits for: the
// state of the window's state machine (WindowState in Pi.Core) as a debug string; signed out, Sign in; in the fallback
// and over a page slow to say it is ready, what happened, with Reload and Show anyway (ERNDL-1185). While the cover is
// up it holds the keyboard, so a key never reaches a page the person cannot see, and the page there is inert, out of a
// screen reader's reach (PageInert in Pi.Core, which PageHost runs: no XAML means reaches WebView2's UI Automation
// tree; README.md, "Known limits"); the keyboard goes back to the page once it is inert no more, so the page's window
// `focus` comes when it can take the focus.
//
// The window, its dialogs and its icon are its variant's (AppPackage.Variant, AppVariant in Pi.Core): "Pi Roam Dev" in
// the dev app.
//
// A command line pi-roam would refuse (PiChoice in Pi.Core) starts no page: the window shows only its cover, without
// the progress ring and the state, and over it a dialog saying why (`choice-refused`), as Restart to Update says its
// failure; closing the dialog closes the window, and with it the app.
using System.Runtime.InteropServices;
using Microsoft.UI;
using Microsoft.UI.Input;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.Web.WebView2.Core;
using Pi.Core;
using Windows.Graphics;
using Windows.UI;
using Windows.UI.ViewManagement;

namespace Pi;

/// <summary>The window showing the Pi's page.</summary>
public sealed partial class PiWindow : Window
{
	readonly OverlappedPresenter windowed = OverlappedPresenter.Create();
	/// <summary>The text scale's source, kept for its change event.</summary>
	readonly UISettings settings = new();
	/// <summary>
	/// The channel to the Pi and what it prepares in each web view (<see cref="ChannelOf"/>). The only place that names
	/// them: the web view gets them. None for a refused command line, which starts no page.
	/// </summary>
	readonly (IPiChannel Channel, Action<CoreWebView2> Prepare)? pi;
	/// <summary>The command line's refusal, said once the window is laid out; none when it chose a Pi.</summary>
	readonly PiChoice.Refused? refused;
	readonly TitlebarLayout layout;
	/// <summary>
	/// WebView2's environment (its browser process), started with the window so it starts while XAML loads.
	/// </summary>
	Task<CoreWebView2Environment> environment = CreateEnvironment();
	PageHost? page;
	/// <summary>
	/// A button pressed on the cover while no web view takes presses: the next one's, once its start is over.
	/// </summary>
	readonly PressHold<PageHost> presses = new();
	/// <summary>The XAML root whose changes the window follows, once loaded.</summary>
	XamlRoot? root;
	/// <summary>Whether the window closed: nothing it hears or queued changes anything after that.</summary>
	bool closed;
	/// <summary>Whether the cover holds the keyboard it took from the page.</summary>
	bool keyboardHeld;
	/// <summary>
	/// Whether the page shown is owed the keyboard, held meanwhile by <c>KeyboardHold</c>, until it is inert no more.
	/// </summary>
	bool keyboardOwed;
	/// <summary>The app's updater; none unpackaged (a development build) or for a package without a feed.</summary>
	readonly Updater? updater;
	/// <summary>Whether an update is ready: Restart to Update shows (UpdateBar), but never in full screen.</summary>
	bool updateReady;
	/// <summary>The failed Restart to Update said last, so each is said once.</summary>
	UpdateFailure? restartFailureSaid;

	/// <summary>
	/// A window, centred on its screen, that starts showing the Pi <paramref name="choice"/> names once it is laid out,
	/// or says why the command line was refused.
	/// </summary>
	public PiWindow(PiChoice choice)
	{
		refused = choice as PiChoice.Refused;
		pi = refused is null ? ChannelOf(choice) : null;
		InitializeComponent();
		Title = AppPackage.Variant.DisplayName;
		// No XAML element is the title bar (no SetTitleBar): the caption is what the page answers the window may drag
		// from, marked as regions (MarkCaption), so the rest of the bar stays the page's.
		ExtendsContentIntoTitleBar = true;
		AppWindow.TitleBar.PreferredHeightOption = TitleBarHeightOption.Tall;
		AppWindow.TitleBar.ButtonBackgroundColor = Colors.Transparent;
		AppWindow.TitleBar.ButtonInactiveBackgroundColor = Colors.Transparent;
		AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", AppPackage.Variant.Icon));
		windowed.PreferredMinimumWidth = 480;
		windowed.PreferredMinimumHeight = 360;
		AppWindow.SetPresenter(windowed);
		layout = new TitlebarLayout(areas => page?.Update(areas), MarkCaption, () => page?.PointerAt(null));
		Place();
		ApplyTheme();
		var messages = new WindowSubclass(this);
		FirstFrame.Paint(this, messages, PageColor);
		FullScreenKey.Attach(this, messages, ToggleFullScreen);
		CursorWatch.Start(this, messages.Window, cursor =>
		{
			page?.PointerAt(layout.Pointer(cursor));
			return layout.LookEachFrame;
		});
		Root.Loaded += OnLoaded;
		Root.SizeChanged += OnSizeChanged;
		Root.ActualThemeChanged += OnThemeChanged;
		AppWindow.Changed += OnAppWindowChanged;
		settings.TextScaleFactorChanged += OnTextScaleChanged;
		UpdateBar.SizeChanged += OnSizeChanged;
		Closed += OnClosed;
		updater = refused is null ? Updater.Start(DispatcherQueue, ShowUpdate, choice) : null;
	}

	/// <summary>
	/// Laid out: the window follows its XAML root and starts showing the Pi, once, or says the command line's refusal.
	/// </summary>
	void OnLoaded(object sender, RoutedEventArgs args)
	{
		// An element is loaded again when it is put back into the tree: attached once.
		Root.Loaded -= OnLoaded;
		root = Root.XamlRoot;
		root.Changed += OnRootChanged;
		Unawaited.Run(refused is null ? StartPageAsync(WindowStart.Opened()) : SayRefusedAsync(refused), App.End);
	}

	/// <summary>Says <paramref name="refusal"/> in a dialog over the bare cover, then closes the window.</summary>
	async Task SayRefusedAsync(PiChoice.Refused refusal)
	{
		Progress.IsActive = false;
		Progress.Visibility = Visibility.Collapsed;
		StateText.Visibility = Visibility.Collapsed;
		var dialog = new ContentDialog
		{
			Title = $"{AppPackage.Variant.DisplayName} can't open that Pi",
			Content = $"{refusal.Reason}\n\n{PiChoice.Usage(AppPackage.Variant)}",
			CloseButtonText = "Close",
			XamlRoot = Root.XamlRoot,
		};
		AutomationProperties.SetAutomationId(dialog, "choice-refused");
		await dialog.ShowAsync();
		// Closed meanwhile (its caption's close): nothing is left to close.
		if (!closed) Close();
	}

	void OnRootChanged(XamlRoot sender, XamlRootChangedEventArgs args) => Measure();

	void OnSizeChanged(object sender, SizeChangedEventArgs args) => Measure();

	void OnThemeChanged(FrameworkElement sender, object args) => ApplyTheme();

	void OnAppWindowChanged(AppWindow sender, AppWindowChangedEventArgs change)
	{
		if (change.DidPresenterChange || change.DidSizeChange) Measure();
	}

	/// <summary>The text scale changed (on a thread of its own): measured on the UI thread.</summary>
	void OnTextScaleChanged(UISettings sender, object args) => Queued.Run(DispatcherQueue, Measure);

	/// <summary>
	/// The window closed: everything it follows is let go (the settings would keep it alive otherwise), and the web view
	/// ends.
	/// </summary>
	void OnClosed(object sender, WindowEventArgs args)
	{
		closed = true;
		Root.Loaded -= OnLoaded;
		if (root is not null) root.Changed -= OnRootChanged;
		Root.SizeChanged -= OnSizeChanged;
		Root.ActualThemeChanged -= OnThemeChanged;
		AppWindow.Changed -= OnAppWindowChanged;
		settings.TextScaleFactorChanged -= OnTextScaleChanged;
		UpdateBar.SizeChanged -= OnSizeChanged;
		updater?.Stop();
		page?.Close();
	}

	/// <summary>1100 x 720 DIPs as on macOS, at most 90 % of the screen's work area, centred.</summary>
	void Place()
	{
		var work = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Primary).WorkArea;
		// Before its first layout the window has no XamlRoot: its scale is its monitor's DPI over 96.
		double scale = GetDpiForWindow(Win32Interop.GetWindowFromWindowId(AppWindow.Id)) / 96.0;
		var size = new SizeInt32(
			Math.Min((int)Math.Round(1100 * scale), work.Width * 9 / 10),
			Math.Min((int)Math.Round(720 * scale), work.Height * 9 / 10));
		AppWindow.MoveAndResize(
			new RectInt32(
				work.X + (work.Width - size.Width) / 2, work.Y + (work.Height - size.Height) / 2, size.Width, size.Height));
	}

	[LibraryImport("user32.dll")]
	private static partial uint GetDpiForWindow(nint window);

	/// <summary>
	/// WebView2's environment with the app's own data folder: never one beside the app, where it may not write.
	/// </summary>
	static Task<CoreWebView2Environment> CreateEnvironment()
	{
		var folder = Path.Combine(AppPackage.DataFolder, "WebView2");
		return CoreWebView2Environment
			.CreateWithOptionsAsync(null, folder, new CoreWebView2EnvironmentOptions())
			.AsTask();
	}

	/// <summary>
	/// The channel to the Pi: the Pi <paramref name="choice"/> names (<c>--pi</c> or <c>--dir</c>, PiChoice in
	/// Pi.Core), else the default Pi on this PC once Pi Roam made its data directory (<c>pi-roam</c> started it once:
	/// <c>%LOCALAPPDATA%\Pi\pis\default</c>, Pi Roam's <c>piDirsOn</c>), over its command channel (LocalPiChannel in
	/// Pi.Core), which needs nothing in the web view; else the stand-in, which serves its page there. A chosen Pi is
	/// never the stand-in: the window waits for one that isn't running. The channel to a remote Pi comes beside them
	/// (ERNDL-1227).
	/// </summary>
	static (IPiChannel Channel, Action<CoreWebView2> Prepare) ChannelOf(PiChoice choice)
	{
		string pis = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pi", "pis");
		string? chosen = choice.DataDirectory(pis);
		string data = chosen ?? Path.Combine(pis, "default");
		if (chosen is not null || Directory.Exists(data))
		{
			// By its real path, as Pi Roam names its pipe and as the profile's key needs it.
			string real = PiDataDirectory.RealPath(data);
			return (new LocalPiChannel(real, PiDataDirectory.Key(real)), _ => { });
		}
		var standIn = new StandInChannel();
		return (standIn, standIn.Prepare);
	}

	/// <summary>
	/// Puts a new web view under the cover and starts it from <paramref name="start"/>; one that is done makes the next
	/// when the window's table needs one, starting where the table left it.
	/// </summary>
	async Task StartPageAsync(WindowStart start)
	{
		// Replaced from the dispatcher's next turn, not inside the old web view's own event.
		var events = new PageEvents(
			Show, layout.Drag, Follow, (gone, next) => Queued.Run(DispatcherQueue, () => ReplacePage(gone, next)),
			Uncovered);
		// A window with a refusal starts no page, so the channel is there.
		var (channel, prepare) = pi!.Value;
		var started = new PageHost(Background(), channel, prepare, events, start);
		page = started;
		// After the cover among the root's children, under it by the cover's z-index: UI Automation stops at the web
		// view's own tree, so an element after it that is shown again is never found (measured: the cover raised again).
		Root.Children.Add(started.View);
		// What the new web view's model starts in, before it tells anything.
		Show(started.State);
		if (layout.Areas is { } areas) started.Update(areas);
		await started.StartAsync(environment);
		if (page == started) presses.Started(started);
	}

	/// <summary>
	/// <paramref name="gone"/>'s browser ended and the window's table needs a new web view: one in a new environment,
	/// starting from <paramref name="next"/> (a sign-in, or the route's load).
	/// </summary>
	void ReplacePage(PageHost gone, WindowStart next)
	{
		if (closed || page != gone) return;
		// Its browser ended, so nothing of it is shared with the next: closed first; the next one's cover rises in this
		// same turn.
		gone.Close();
		Root.Children.Remove(gone.View);
		environment = CreateEnvironment();
		// The page's answers were the web view's that is gone.
		layout.Drag(null);
		Unawaited.Run(StartPageAsync(next), App.End);
	}

	/// <summary>
	/// Measures the window: its width, the text scale, its rasterization scale and the caption bar (none in full
	/// screen); the page and Windows' caption get what changed (TitlebarLayout). Work queued before the window closed
	/// does nothing.
	/// </summary>
	void Measure()
	{
		// The XAML root is there from the first layout on, before Loaded.
		if (closed || Root.XamlRoot is not { } xamlRoot || Root.ActualWidth == 0) return;
		var titleBar = AppWindow.TitleBar;
		bool fullScreen = AppWindow.Presenter.Kind == AppWindowPresenterKind.FullScreen;
		double scale = xamlRoot.RasterizationScale;
		// Restart to Update sits in the bar's row beside the caption buttons, and the page keeps clear of both: its
		// width is part of the trailing caption buttons' the page is told of, as Windows' own buttons are (in physical
		// pixels, as the bar's), so the titlebar area and the covered caption end before it.
		bool update = updateReady && !fullScreen;
		UpdateBar.Visibility = update ? Visibility.Visible : Visibility.Collapsed;
		UpdateBar.Margin = new Thickness(0, 0, titleBar.RightInset / scale, 0);
		UpdateBar.Height = titleBar.Height / scale;
		// Not while Windows reports no caption buttons (minimized, for a moment while restored: TitlebarLayout keeps the
		// last areas then), so that measure still reads as one without them.
		bool buttons = titleBar.LeftInset > 0 || titleBar.RightInset > 0;
		double button = update && buttons ? Math.Ceiling(UpdateBar.ActualWidth * scale) : 0;
		layout.Measure(new WindowMeasure(
			Root.ActualWidth,
			settings.TextScaleFactor,
			scale,
			fullScreen ? null : new CaptionBar(titleBar.Height, titleBar.LeftInset, titleBar.RightInset + button)));
	}

	/// <summary>
	/// Shows the updater's <paramref name="state"/>: Restart to Update while an update is ready (once laid out, its
	/// width reaches the page through Measure); a Restart to Update that failed is said once, as the person asked for
	/// it. A failed check or download is not said here: it waits for the next check, and Settings shows it
	/// (ERNDL-1233).
	/// </summary>
	void ShowUpdate(UpdateMachine state)
	{
		if (closed) return;
		updateReady = state.OffersRestart;
		Measure();
		if (state.Failure is UpdateFailure.Restart failure && !ReferenceEquals(failure, restartFailureSaid))
		{
			restartFailureSaid = failure;
			string name = AppPackage.Variant.DisplayName;
			var dialog = new ContentDialog
			{
				Title = $"{name} couldn't install the update",
				Content = $"{name} stays on this version for now. You can try again with Restart to Update.",
				CloseButtonText = "OK",
				XamlRoot = Root.XamlRoot,
			};
			AutomationProperties.SetAutomationId(dialog, "update-failed");
			Unawaited.Run(dialog.ShowAsync().AsTask(), App.End);
		}
	}

	/// <summary>The person clicked Restart to Update.</summary>
	void OnRestartToUpdate(object sender, RoutedEventArgs args) => updater?.Restart();

	/// <summary>Gives Windows the window's caption, <paramref name="rects"/> in physical pixels.</summary>
	void MarkCaption(PhysicalRect[] rects)
	{
		var source = InputNonClientPointerSource.GetForWindowId(AppWindow.Id);
		// No rectangles (also cleared) give the caption back to WinUI's own title bar, the whole top of the window
		// (measured): no caption is one rectangle of no size.
		RectInt32[] caption = rects.Length == 0
			? [new RectInt32(0, 0, 0, 0)]
			: [.. rects.Select(rect => new RectInt32(rect.X, rect.Y, rect.Width, rect.Height))];
		source.SetRegionRects(NonClientRegionKind.Caption, caption);
	}

	/// <summary>
	/// Shows <paramref name="state"/>: the page once it is shown (it said it is ready: a frame of it is on screen, after
	/// its first contentful paint, which Chromium reports when the frame was presented, and one more frame); else the
	/// cover, with the state's debug string and, while it is on its way to the page, a progress ring; signed out, that
	/// it is signed out of Pi above Sign in; in trouble (the fallback, a page slow to say it is ready), what happened
	/// above Reload, and Show anyway where a page of the Pi is there.
	/// </summary>
	void Show(WindowState state)
	{
		bool shown = state is WindowState.Shown;
		layout.Cover(!shown);
		if (shown) GiveKeyboardToPage();
		Cover.Visibility = shown ? Visibility.Collapsed : Visibility.Visible;
		if (!shown) HoldKeyboard();
		// A ring that is not active draws nothing, also while the page is shown.
		Progress.IsActive = !shown && state.Loads;
		if (shown) return;
		StateText.Text = state.Describe();
		Progress.Visibility = state.Loads ? Visibility.Visible : Visibility.Collapsed;
		bool signedOut = state is WindowState.SignedOut;
		var trouble = state.Trouble;
		// An action going away focused (pressed by any means, also reached with Tab while the page had no keyboard): the
		// cover holds the keyboard, to give it to the page once shown.
		if ((!signedOut && Focused(SignInButton)) || (trouble is null && Focused(ReloadButton)) ||
			(!state.OffersShowAnyway && Focused(ShowAnywayButton)))
			keyboardHeld = CoverFocus.Focus(FocusState.Programmatic);
		SignedOutText.Visibility = signedOut ? Visibility.Visible : Visibility.Collapsed;
		SignInButton.Visibility = signedOut ? Visibility.Visible : Visibility.Collapsed;
		TroubleText.Text = trouble switch
		{
			FallbackReason.Crashed => "The page stopped working.",
			FallbackReason.Unreachable => "Pi isn't reachable.",
			FallbackReason.SignInRefused => "Couldn't sign in.",
			FallbackReason.NotReady => "The page isn't responding.",
			_ => "",
		};
		TroubleText.Visibility = trouble is null ? Visibility.Collapsed : Visibility.Visible;
		TroubleActions.Visibility = trouble is null ? Visibility.Collapsed : Visibility.Visible;
		ShowAnywayButton.Visibility = state.OffersShowAnyway ? Visibility.Visible : Visibility.Collapsed;
		// With the keyboard held and no action focused: on the cover's first action, so Enter or Space takes it.
		var first = signedOut ? SignInButton : trouble is null ? null : ReloadButton;
		if (keyboardHeld && first is not null && !Focused(SignInButton) && !Focused(ReloadButton) &&
			!Focused(ShowAnywayButton))
			first.Focus(FocusState.Programmatic);
	}

	static bool Focused(Control control) => control.FocusState != FocusState.Unfocused;

	/// <summary>
	/// The person pressed Sign in (signed out) or Reload (in trouble) on the cover: the window signs in.
	/// </summary>
	void OnSignIn(object sender, RoutedEventArgs args) => Press(host => host.SignIn());

	/// <summary>The person pressed Show anyway on the cover: the page there is shown as it is.</summary>
	void OnShowAnyway(object sender, RoutedEventArgs args) => Press(host => host.ShowAnyway());

	/// <summary>
	/// Takes the person's <paramref name="press"/> to the web view, or holds it for the next one once its start is over
	/// (PressHold).
	/// </summary>
	void Press(Func<PageHost, bool> press) => presses.Press(page, press);

	/// <summary>
	/// The cover, up, takes the keyboard from the web view (or from the hold, while the page is owed it) and the web
	/// view leaves the tab order: a key pressed on a covered page (a button it focused before, a hello in another
	/// version covered it) does nothing.
	/// </summary>
	void HoldKeyboard()
	{
		if (page is null) return;
		page.View.IsTabStop = false;
		// Owed and not given yet: the cover takes it back from the hold.
		if (keyboardOwed)
		{
			keyboardOwed = false;
			keyboardHeld = CoverFocus.Focus(FocusState.Programmatic);
			return;
		}
		if (page.View.FocusState == FocusState.Unfocused) return;
		keyboardHeld = CoverFocus.Focus(FocusState.Programmatic);
	}

	/// <summary>
	/// The page, shown, gets the keyboard if the cover has it (taken from the page, or on a button of the cover's, Show
	/// anyway pressed with the keyboard), and is in the tab order again, once it is inert no more (Uncovered): the
	/// page's window `focus` comes when it can take the focus (an inert document cannot), as a page arriving with the
	/// window's focus takes it. Meanwhile the hold outside the cover has the keyboard; else the focus stays where it is.
	/// </summary>
	void GiveKeyboardToPage()
	{
		keyboardHeld = false;
		// Before the cover goes: a collapsed cover has given its focus away already.
		if (!Focused(CoverFocus) && !Focused(SignInButton) && !Focused(ReloadButton) && !Focused(ShowAnywayButton))
			return;
		keyboardOwed = true;
		// A tab stop only to take the focus, which it keeps: Tab never lands on it.
		KeyboardHold.IsTabStop = true;
		KeyboardHold.Focus(FocusState.Programmatic);
		KeyboardHold.IsTabStop = false;
	}

	/// <summary>
	/// <paramref name="uncovered"/>'s page shown is inert no more: it is in the tab order again, and gets the keyboard
	/// owed unless the person gave it the focus meanwhile (a click).
	/// </summary>
	void Uncovered(PageHost uncovered)
	{
		if (closed || uncovered != page || page.State is not WindowState.Shown) return;
		page.View.IsTabStop = true;
		if (!keyboardOwed) return;
		keyboardOwed = false;
		if (page.View.FocusState == FocusState.Unfocused) page.View.Focus(FocusState.Programmatic);
	}

	/// <summary>
	/// The page's colour behind everything (the window, the cover, WebView2's own background) and caption glyphs that
	/// show on it.
	/// </summary>
	void ApplyTheme()
	{
		var background = Background();
		var brush = new SolidColorBrush(background);
		Root.Background = brush;
		Cover.Background = brush;
		if (page is not null) page.View.DefaultBackgroundColor = background;
		var glyph = Dark ? Colors.White : Colors.Black;
		var titleBar = AppWindow.TitleBar;
		titleBar.ButtonForegroundColor = glyph;
		titleBar.ButtonHoverForegroundColor = glyph;
		titleBar.ButtonPressedForegroundColor = glyph;
		titleBar.ButtonInactiveForegroundColor = Color.FromArgb(0x80, glyph.R, glyph.G, glyph.B);
	}

	/// <summary>
	/// Follows the page's <paramref name="preference"/>: the window's theme forced, or Windows' (ApplyTheme follows).
	/// The preference, not the scheme the page resolved it to, so the page's <c>system</c> keeps following Windows.
	/// </summary>
	void Follow(Appearance preference) => Root.RequestedTheme = preference switch
	{
		Appearance.Light => ElementTheme.Light,
		Appearance.Dark => ElementTheme.Dark,
		_ => ElementTheme.Default,
	};

	bool Dark => Root.ActualTheme == ElementTheme.Dark;

	Rgb PageColor() => Dark ? PageBackground.Dark : PageBackground.Light;

	Color Background()
	{
		var rgb = PageColor();
		return Color.FromArgb(0xFF, rgb.R, rgb.G, rgb.B);
	}

	void ToggleFullScreen()
	{
		if (AppWindow.Presenter.Kind == AppWindowPresenterKind.FullScreen) AppWindow.SetPresenter(windowed);
		else AppWindow.SetPresenter(AppWindowPresenterKind.FullScreen);
	}
}
