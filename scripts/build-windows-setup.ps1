param(
    [string] $Bundle = (Join-Path $PSScriptRoot '../Spool.zip'),
    [string] $OutputPath = (Join-Path $PSScriptRoot '../Spool-Setup.exe')
)

$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$bundlePath = (Resolve-Path -LiteralPath $Bundle).Path
$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
$framework = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
if (!(Test-Path -LiteralPath (Join-Path $framework 'csc.exe'))) {
    $framework = Join-Path $env:WINDIR 'Microsoft.NET/Framework/v4.0.30319'
}
$compiler = Join-Path $framework 'csc.exe'

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($bundlePath)
try {
    $entry = $zip.GetEntry('manifest.json')
    if (!$entry) { throw 'Spool.zip must contain manifest.json at its root.' }
    $reader = [System.IO.StreamReader]::new($entry.Open())
    try { $version = ($reader.ReadToEnd() | ConvertFrom-Json).version }
    finally { $reader.Dispose() }
}
finally { $zip.Dispose() }
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'The installer requires a three-part Spool version.' }

$metadata = [System.IO.Path]::GetTempFileName()
$icon = [System.IO.Path]::GetTempFileName()
try {
    @"
using System.Reflection;
[assembly: AssemblyTitle("Spool Setup")]
[assembly: AssemblyProduct("Spool")]
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyFileVersion("$version.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]
"@ | Set-Content -LiteralPath $metadata -Encoding utf8

    $png = [System.IO.File]::ReadAllBytes((Join-Path $project 'extension/assets/icon-128.png'))
    $writer = [System.IO.BinaryWriter]::new([System.IO.File]::Create($icon))
    try {
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]1)
        $writer.Write([byte]128)
        $writer.Write([byte]128)
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$png.Length)
        $writer.Write([uint32]22)
        $writer.Write($png)
    }
    finally { $writer.Dispose() }

    $references = @('System.IO.Compression.dll', 'System.Net.Http.dll', 'System.Web.Extensions.dll', 'System.Windows.Forms.dll', 'System.Drawing.dll')
    $arguments = @('/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001', "/out:$output", "/win32icon:$icon", "/resource:$bundlePath,Spool.zip")
    $arguments += $references | ForEach-Object { '/reference:' + (Join-Path $framework $_) }
    $arguments += @('UIAutomationClient.dll', 'UIAutomationTypes.dll') | ForEach-Object { '/reference:' + (Join-Path $framework "WPF/$_") }
    $arguments += @('Setup.cs', 'SetupForm.cs', 'ChromeExtensions.cs', 'AutoUpdater.cs', 'PackageFiles.cs') | ForEach-Object { Join-Path $project "windows/$_" }
    & $compiler @arguments $metadata
    if ($LASTEXITCODE -ne 0) { throw 'Failed to build Spool Setup.' }
    Get-Item -LiteralPath $output
}
finally {
    Remove-Item -LiteralPath $metadata, $icon
}
