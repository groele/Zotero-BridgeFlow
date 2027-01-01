#requires -Version 7.4
# Windows only. Run against the built XPI or reproduce the host race without it.
param([switch]$HostOnly, [string]$ZoteroBin = (Join-Path $env:ProgramFiles 'Zotero\zotero.exe'))
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$binary = (Resolve-Path -LiteralPath $ZoteroBin).Path
if ((Get-AuthenticodeSignature -LiteralPath $binary).Status -ne 'Valid') { throw 'Unverified Zotero executable' }
$root = Join-Path ([IO.Path]::GetTempPath()) ('bridgeflow-gallery-' + [guid]::NewGuid().ToString('N'))
$profileDir = Join-Path $root 'profile'
$data = Join-Path $root 'data'
$extensions = Join-Path $profileDir 'extensions'
$driver = Join-Path $root 'driver'
$result = Join-Path $root 'result.json'
$environment = @{}
foreach ($name in 'APPDATA','LOCALAPPDATA','TEMP','TMP') {
    $environment[$name] = Join-Path $root $name
}
foreach ($dir in @($extensions,$data,$driver) + @($environment.Values)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
}
$environment.MOZ_HEADLESS = '1'
$manifest = Get-Content -LiteralPath "$repo\manifest.json" -Raw | ConvertFrom-Json
$version = $manifest.version
if (!$HostOnly) {
    $feed = Get-Content -LiteralPath "$repo\update.json" -Raw | ConvertFrom-Json
    $update = $feed.addons.'bridgeflow@groele'.updates[0]
    $copy = Join-Path $extensions 'bridgeflow@groele.xpi'
    Copy-Item -LiteralPath "$repo\dist\Zotero-BridgeFlow-$version.xpi" -Destination $copy
    if ($update.version -ne $version -or 'sha512:' + (Get-FileHash $copy -Algorithm SHA512).Hash -ne $update.update_hash) {
        throw 'Rebuild and verify the XPI first'
    }
}
$manifest.name = 'Isolated gallery test'
$manifest.applications.zotero.id = 'gallery-test@example.org'
$manifest.applications.zotero.update_url = 'https://example.org/test.json'
$manifest.PSObject.Properties.Remove('icons')
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath "$driver\manifest.json" -Encoding utf8NoBOM
$config = @{ profile=$profileDir; data=$data; output=$result; hostOnly=[bool]$HostOnly; version=$version }
$prefix = 'const cfg = ' + ($config | ConvertTo-Json -Compress) + ';'
$source = Get-Content -LiteralPath "$PSScriptRoot\gallery-probe.js" -Raw
Set-Content -LiteralPath "$driver\bootstrap.js" -Value ($prefix + [Environment]::NewLine + $source) -Encoding utf8NoBOM
[IO.Compression.ZipFile]::CreateFromDirectory($driver, "$extensions\gallery-test@example.org.xpi")
$prefs = @{
    'extensions.zotero.useDataDir'=$true
    'extensions.zotero.dataDir'=$data
    'extensions.autoDisableScopes'=0
    'extensions.enabledScopes'=15
    'extensions.update.enabled'=$false
    'extensions.zoteroWinWordIntegration.skipInstallation'=$true
    'extensions.zoteroOpenOfficeIntegration.skipInstallation'=$true
    'extensions.zotero.sync.autoSync'=$false
    'extensions.zotero.firstRun2'=$false
    'extensions.zotero.connector.enabled'=$false
    'extensions.zotero.httpServer.enabled'=$false
    'extensions.zotero.bridgeflow.backup.root'=(Join-Path $root 'backup')
    'extensions.zotero.bridgeflow.dailyFolder.autoFileNewItems'=$false
    'app.update.auto'=$false
}
$prefs.GetEnumerator() | ForEach-Object {
    'user_pref("' + $_.Key + '", ' + (ConvertTo-Json $_.Value -Compress) + ');'
} | Set-Content -LiteralPath "$profileDir\user.js" -Encoding utf8NoBOM
Write-Output $result
$launch = @{
    FilePath=$binary; Environment=$environment; WorkingDirectory=$root; WindowStyle='Hidden'
    ArgumentList=@('-no-remote','-wait-for-browser','-offline','-headless','-profile',('"' + $profileDir + '"'))
    RedirectStandardOutput="$root\stdout.log"; RedirectStandardError="$root\stderr.log"
}
$process = Start-Process @launch -PassThru
if (!$process.WaitForExit(120000)) {
    $process.Kill()
    throw 'Isolated test timed out'
}
$report = Get-Content -LiteralPath $result -Raw | ConvertFrom-Json
$report | ConvertTo-Json -Depth 6
if (!$report.pass) { throw 'Gallery smoke check failed' }
