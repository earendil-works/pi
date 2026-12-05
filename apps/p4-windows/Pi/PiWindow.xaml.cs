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
// the page until the page said it is ready (a frame of it on screen), again for each new document. Under the cover the
// window says what it waits for: the state of the window's state machine (WindowState in Pi.Core) as a debug string.
// While the cover is up it holds the keyboard, so a key never reaches a page the person cannot see.
using System.Runtime.InteropServices;
using Microsoft.UI;
using Microsoft.UI.Input;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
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
	/// The channel to the Pi: the stand-in until the channel to a remote Pi takes its place (ERNDL-1227). The only place
	/// that names it: the web view gets it as a channel and what it prepares.
	/// </summary>
	readonly StandInChannel channel = new();
	readonly TitlebarLayout layout;
	/// <summary>
	/// WebView2's environment (its browser process), started with the window so it starts while XAML loads.
	/// </summary>
	Task<CoreWebView2Environment> environment = CreateEnvironment();
	PageHost? page;
	/// <summary>The XAML root whose changes the window follows, once loaded.</summary>
	XamlRoot? root;
	/// <summary>Whether the window closed: nothing it hears or queued changes anything after that.</summary>
	bool closed;
	/// <summary>Whether the cover holds the keyboard it took from the page.</summary>
	bool keyboardHeld;
	/// <summary>The recoveries the window's web views made since a page was last on screen.</summary>
	readonly RecoveryBudget budget = new();

	/// <summary>A window, centred on its screen, that starts showing the Pi once it is laid out.</summary>
	public PiWindow()
	{
		InitializeComponent();
		// No XAML element is the title bar (no SetTitleBar): the caption is what the page answers the window may drag
		// from, marked as regions (MarkCaption), so the rest of the bar stays the page's.
		ExtendsContentIntoTitleBar = true;
		AppWindow.TitleBar.PreferredHeightOption = TitleBarHeightOption.Tall;
		AppWindow.TitleBar.ButtonBackgroundColor = Colors.Transparent;
		AppWindow.TitleBar.ButtonInactiveBackgroundColor = Colors.Transparent;
		AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "Pi.ico"));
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
		Closed += OnClosed;
	}

	/// <summary>Laid out: the window follows its XAML root and starts showing the Pi, once.</summary>
	void OnLoaded(object sender, RoutedEventArgs args)
	{
		// An element is loaded again when it is put back into the tree: attached once.
		Root.Loaded -= OnLoaded;
		root = Root.XamlRoot;
		root.Changed += OnRootChanged;
		Unawaited.Run(StartPageAsync(), App.End);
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
		var folder = Path.Combine(
			Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), App.DataName, "WebView2");
		return CoreWebView2Environment
			.CreateWithOptionsAsync(null, folder, new CoreWebView2EnvironmentOptions())
			.AsTask();
	}

	/// <summary>
	/// Puts a new web view under the cover and starts it, with the recoveries the ones before it made (RecoveryBudget);
	/// one that is done makes the next.
	/// </summary>
	async Task StartPageAsync()
	{
		// Replaced from the dispatcher's next turn, not inside the old web view's own event.
		var events = new PageEvents(
			Show, layout.Drag, Follow, gone => Queued.Run(DispatcherQueue, () => ReplacePage(gone)));
		var started = new PageHost(Background(), channel, channel.Prepare, events, budget);
		page = started;
		// After the cover among the root's children, under it by the cover's z-index: UI Automation stops at the web
		// view's own tree, so an element after it that is shown again is never found (measured: the cover raised again).
		Root.Children.Add(started.View);
		// What the new web view's model starts in (connecting), before it tells anything.
		Show(started.State);
		if (layout.Areas is { } areas) started.Update(areas);
		await started.StartAsync(environment);
	}

	/// <summary>
	/// <paramref name="gone"/>'s browser ended: a new web view in a new environment, signed in again. A browser that
	/// ended again before a page was shown since ended the app instead (PageModel, RecoveryBudget).
	/// </summary>
	void ReplacePage(PageHost gone)
	{
		if (closed || page != gone) return;
		// Its browser ended, so nothing of it is shared with the next: closed first; the next one's cover rises in this
		// same turn.
		gone.Close();
		Root.Children.Remove(gone.View);
		environment = CreateEnvironment();
		// The page's answers were the web view's that is gone.
		layout.Drag(null);
		Unawaited.Run(StartPageAsync(), App.End);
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
		layout.Measure(new WindowMeasure(
			Root.ActualWidth,
			settings.TextScaleFactor,
			xamlRoot.RasterizationScale,
			AppWindow.Presenter.Kind == AppWindowPresenterKind.FullScreen
				? null
				: new CaptionBar(titleBar.Height, titleBar.LeftInset, titleBar.RightInset)));
	}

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
	/// cover, with the state's debug string and, while it is on its way to the page, a progress ring, or, signed out,
	/// that it is signed out of Pi above Sign in.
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
		// Sign in going away focused (pressed by any means, also reached with Tab while the page had no keyboard): the
		// cover holds the keyboard, to give it to the page once shown.
		if (!signedOut && SignInButton.FocusState != FocusState.Unfocused)
			keyboardHeld = CoverFocus.Focus(FocusState.Programmatic);
		SignedOutText.Visibility = signedOut ? Visibility.Visible : Visibility.Collapsed;
		SignInButton.Visibility = signedOut ? Visibility.Visible : Visibility.Collapsed;
		// Signed out with the keyboard held: on the cover's one action, so Enter or Space signs in.
		if (signedOut && keyboardHeld) SignInButton.Focus(FocusState.Programmatic);
	}

	/// <summary>The person pressed Sign in on the cover (signed out): the web view there signs in.</summary>
	void OnSignIn(object sender, RoutedEventArgs args) => page?.SignIn();

	/// <summary>
	/// The cover, up, takes the keyboard from the web view and the web view leaves the tab order: a key pressed on a
	/// covered page (a button it focused before, a hello in another version covered it) does nothing.
	/// </summary>
	void HoldKeyboard()
	{
		if (page is null) return;
		page.View.IsTabStop = false;
		if (page.View.FocusState == FocusState.Unfocused) return;
		keyboardHeld = CoverFocus.Focus(FocusState.Programmatic);
	}

	/// <summary>
	/// The page, shown, is in the tab order again and gets the keyboard back if the cover took it from the page; else
	/// the focus stays where it is (a page shown for the first time is not focused, as before the cover held keys).
	/// </summary>
	void GiveKeyboardToPage()
	{
		if (page is null) return;
		page.View.IsTabStop = true;
		if (!keyboardHeld) return;
		keyboardHeld = false;
		// Before the cover goes: a collapsed cover has given its focus away already.
		if (CoverFocus.FocusState != FocusState.Unfocused) page.View.Focus(FocusState.Programmatic);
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
