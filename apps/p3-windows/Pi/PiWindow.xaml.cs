// The window: the page's web view (PageHost.cs) fills it and the app's content extends into the title bar, so the
// system's caption buttons float over the page at the trailing edge (and with them Snap Layouts). The window measures
// them and hands the page its safe areas; the page reports its controls in the titlebar area, and the rest of the area
// is the window's caption, where Windows drags, snaps and opens the system menu (CaptionRegions in Pi.Core). F11 puts
// the window in full screen: no caption buttons, the whole top edge the page's.
//
// Lengths: the page's CSS pixels are DIPs divided by the text scale (Settings, Accessibility, Text size: WebView2 in
// WinUI zooms the page by it, measured), and Windows takes the caption in physical pixels, CSS pixels times the
// window's rasterization scale and the text scale. Both are followed live.
//
// Nothing flashes: the window's own surface, XAML's background, the cover and WebView2's own background are the page's
// background colour, the window is cloaked until XAML drew its first frame (FirstFrame.cs), and the cover stays over
// the page until the page said it is ready (a frame of it on screen), again for each new document. Under the cover the
// window says what it waits for: the state of the window's state machine (WindowState in Pi.Core) as a debug string.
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
using Rect = Pi.Core.Rect;

namespace Pi;

/// <summary>The window showing the Pi's page.</summary>
public sealed partial class PiWindow : Window
{
	readonly OverlappedPresenter windowed = OverlappedPresenter.Create();
	/// <summary>The text scale's source, kept for its change event.</summary>
	readonly UISettings settings = new();
	/// <summary>
	/// WebView2's environment (its browser process), started with the window so it starts while XAML loads.
	/// </summary>
	Task<CoreWebView2Environment> environment = CreateEnvironment();
	PageHost? page;
	/// <summary>The safe areas measured last; none before the window's first layout.</summary>
	SafeAreas? measured;
	/// <summary>Physical pixels per CSS pixel, as measured last.</summary>
	double pixels = 1;
	/// <summary>The page's controls in the titlebar area, as it reported them last.</summary>
	IReadOnlyList<Rect> controls = [];
	/// <summary>The caption given to Windows last.</summary>
	PhysicalRect[] caption = [];
	/// <summary>Whether the window closed: no web view is made after that.</summary>
	bool closed;

	/// <summary>A window, centred on its screen, that starts showing the Pi once it is laid out.</summary>
	public PiWindow()
	{
		InitializeComponent();
		ExtendsContentIntoTitleBar = true;
		AppWindow.TitleBar.PreferredHeightOption = TitleBarHeightOption.Tall;
		AppWindow.TitleBar.ButtonBackgroundColor = Colors.Transparent;
		AppWindow.TitleBar.ButtonInactiveBackgroundColor = Colors.Transparent;
		AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "Pi.ico"));
		windowed.PreferredMinimumWidth = 480;
		windowed.PreferredMinimumHeight = 360;
		AppWindow.SetPresenter(windowed);
		Place();
		ApplyTheme();
		FirstFrame.Paint(this, PageColor);
		FullScreenKey.Attach(this, ToggleFullScreen);

		Root.Loaded += (_, _) =>
		{
			Root.XamlRoot.Changed += (_, _) => Measure();
			Run.Unawaited(StartPageAsync());
		};
		Root.SizeChanged += (_, _) => Measure();
		Root.ActualThemeChanged += (_, _) => ApplyTheme();
		AppWindow.Changed += (_, change) =>
		{
			if (change.DidPresenterChange || change.DidSizeChange) Measure();
		};
		settings.TextScaleFactorChanged += (_, _) => DispatcherQueue.TryEnqueue(Measure);
		Closed += (_, _) =>
		{
			closed = true;
			page?.Close();
		};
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

	/// <summary>Puts a new web view under the cover and starts it; a browser process that ends makes the next.</summary>
	async Task StartPageAsync()
	{
		// Replaced from the dispatcher's next turn, not inside the old web view's own event.
		var events = new PageEvents(Show, OnControls, gone => DispatcherQueue.TryEnqueue(() => ReplacePage(gone)));
		var started = new PageHost(Background(), events);
		page = started;
		Root.Children.Insert(0, started.View);
		if (measured is not null) started.Update(measured);
		await started.StartAsync(environment);
	}

	/// <summary>
	/// The browser process of <paramref name="gone"/> ended: a new environment, a new web view, signed in again.
	/// </summary>
	void ReplacePage(PageHost gone)
	{
		if (closed || page != gone) return;
		gone.Close();
		Root.Children.Remove(gone.View);
		OnControls([]);
		Show(new WindowState.SigningIn());
		environment = CreateEnvironment();
		Run.Unawaited(StartPageAsync());
	}

	/// <summary>
	/// Measures the caption bar in the page's CSS pixels; gives the page and Windows' caption what changed.
	/// </summary>
	void Measure()
	{
		if (Root.XamlRoot is null || Root.ActualWidth == 0) return;
		double text = settings.TextScaleFactor;
		double scale = Root.XamlRoot.RasterizationScale * text;
		var titleBar = AppWindow.TitleBar;
		CaptionBar? bar = AppWindow.Presenter.Kind == AppWindowPresenterKind.FullScreen
			? null
			: new CaptionBar(titleBar.Height / scale, titleBar.LeftInset / scale, titleBar.RightInset / scale);
		// Minimized, and for a moment while it is restored, a window's title bar reports no caption buttons (measured: a
		// full-width bar without them); the page keeps what it had, which a window restored at its size still has.
		if (bar is { } shown && !(shown.Leading > 0 || shown.Trailing > 0)) return;
		pixels = scale;
		var areas = SafeAreas.Measure(Root.ActualWidth / text, bar);
		bool changed = !areas.Equals(measured);
		measured = areas;
		// The caption is in physical pixels: a new scale needs it again, also with the same areas.
		MarkCaption();
		if (changed) page?.Update(areas);
	}

	void OnControls(IReadOnlyList<Rect> reported)
	{
		controls = reported;
		MarkCaption();
	}

	/// <summary>
	/// The titlebar area less the page's controls is the window's caption; given to Windows when it changed.
	/// </summary>
	void MarkCaption()
	{
		if (measured is null) return;
		var rects = CaptionRegions.Physical(CaptionRegions.Of(measured.TitlebarArea, controls), pixels);
		if (rects.SequenceEqual(caption)) return;
		caption = rects;
		InputNonClientPointerSource.GetForWindowId(AppWindow.Id).SetRegionRects(
			NonClientRegionKind.Caption,
			[.. rects.Select(rect => new RectInt32(rect.X, rect.Y, rect.Width, rect.Height))]);
	}

	/// <summary>
	/// Shows <paramref name="state"/>: the page once it is shown (it said it is ready: a frame of it is on screen, after
	/// its first contentful paint, which Chromium reports when the frame was presented, and one more frame); else the
	/// cover, with the state's debug string and, while it loads, a progress ring.
	/// </summary>
	void Show(WindowState state)
	{
		bool shown = state is WindowState.Shown;
		Cover.Visibility = shown ? Visibility.Collapsed : Visibility.Visible;
		// A ring that is not active draws nothing, also while the page is shown.
		Progress.IsActive = !shown && state.Loads;
		if (shown) return;
		StateText.Text = state.Describe();
		Progress.Visibility = state.Loads ? Visibility.Visible : Visibility.Collapsed;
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
