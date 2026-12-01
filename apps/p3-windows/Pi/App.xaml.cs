// The application: one window showing the Pi (PiWindow.xaml.cs).
using Microsoft.UI.Xaml;

namespace Pi;

/// <summary>The application.</summary>
public partial class App : Application
{
	/// <summary>
	/// The app's name for its data under <c>%LocalAppData%</c>: a development build never shares an installed app's
	/// (<c>Earendil.Pi</c>, which the release build takes with the installer, ERNDL-732).
	/// </summary>
	public const string DataName = "Earendil.Pi.Dev";

	PiWindow? window;

	/// <summary>The application, its resources loaded.</summary>
	public App() => InitializeComponent();

	/// <inheritdoc/>
	protected override void OnLaunched(LaunchActivatedEventArgs args)
	{
		window = new PiWindow();
		window.Activate();
	}
}
