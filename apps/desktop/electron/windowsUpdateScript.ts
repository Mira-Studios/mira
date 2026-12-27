import { readFileSync } from 'node:fs';
const psQuote = (value: string) => `'${value.replaceAll("'", "''")}'`;

// WPF runs outside Mira, so Windows can replace the installed executable while
// the custom progress window remains visible. Never run the installer elevated
// ourselves: NSIS handles the existing per-user/per-machine install scope.
export function windowsUpdateScript(installer: string, executable: string, profileArg: string, parentPid: number, readyFile?: string): string {
  return `
Add-Type -AssemblyName PresentationFramework
$ErrorActionPreference = 'Stop'
$view = @'
${readFileSync(new URL('./setup.xaml', import.meta.url), 'utf8')}
'@
$window = [Windows.Markup.XamlReader]::Parse($view)
$window.Title = 'Updating Mira'
$window.FindName('Version').Text = 'Updating'
foreach ($name in 'Install','Options','Advanced','Close') { $window.FindName($name).Visibility = 'Collapsed' }
$window.FindName('Working').Visibility = 'Visible'
$window.FindName('Header').Add_MouseLeftButtonDown({ $window.DragMove() })
$window.FindName('Close').Add_Click({ $window.Close() })
Add-Type -AssemblyName System.Drawing
$icon = [Drawing.Icon]::ExtractAssociatedIcon(${psQuote(executable)})
$window.FindName('Logo').Source = [Windows.Interop.Imaging]::CreateBitmapSourceFromHIcon($icon.Handle, [Windows.Int32Rect]::Empty, [Windows.Media.Imaging.BitmapSizeOptions]::FromEmptyOptions())
$icon.Dispose()
$status = $window.FindName('Status')
$status.Text = 'Closing Mira…'
$window.FindName('Hint').Text = 'Mira will reopen automatically when the update finishes.'
$bar = $window.FindName('Bar')
$script:finished = $false
$window.Add_Closing({ param($sender, $event) if (!$script:finished) { $event.Cancel = $true } })
$script:installer = $null
$script:deadline = (Get-Date).AddSeconds(60)
$timer = New-Object Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(500)
$timer.Add_Tick({
  try {
    if (!$script:installer) {
      if (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $script:deadline) { throw 'Mira could not close. Close Mira and try again.' }
        return
      }
      $status.Text = 'Installing update…'
      $script:installer = Start-Process -FilePath ${psQuote(installer)} -ArgumentList '/S', '--updated' -PassThru
      return
    }
    if (!$script:installer.HasExited) { return }
    if ($script:installer.ExitCode -ne 0) { throw "Installer failed (exit $($script:installer.ExitCode)). Please try again." }
    Start-Process -FilePath ${psQuote(executable)} -ArgumentList ${psQuote(profileArg)}
    $script:finished = $true; $timer.Stop(); $window.Close()
  } catch {
    $script:finished = $true; $timer.Stop(); $bar.IsIndeterminate = $false
    $bar.Visibility = 'Collapsed'
    $window.FindName('Close').Visibility = 'Visible'
    $window.FindName('Hint').Text = 'Close this window and try again.'
    $status.Text = $_.Exception.Message
  }
})
$window.Add_ContentRendered({ ${readyFile ? `[System.IO.File]::WriteAllText(${psQuote(readyFile)}, 'ready')` : ''} })
$timer.Start()
$window.ShowDialog() | Out-Null
Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force -ErrorAction SilentlyContinue
`;
}

