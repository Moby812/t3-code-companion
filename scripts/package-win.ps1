$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $root
if([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64'){throw 'This packager builds Windows x64 only'}
npm run build
if($LASTEXITCODE){exit $LASTEXITCODE}
$runtime=Join-Path $root 'node_modules\electron\dist'
if(!(Test-Path -LiteralPath (Join-Path $runtime 'electron.exe'))){throw 'Run npm exec -- install-electron first'}
$release=Join-Path $root 'release'
[IO.Directory]::CreateDirectory($release)|Out-Null
$tag=Get-Date -Format 'yyyyMMdd-HHmmss'
$out=Join-Path $release "T3-Companion-win-x64-$tag"
[IO.Directory]::CreateDirectory($out)|Out-Null
Copy-Item -Path (Join-Path $runtime '*') -Destination $out -Recurse
Rename-Item -LiteralPath (Join-Path $out 'electron.exe') -NewName 'T3 Companion.exe'
$target=Join-Path $out 'resources\app'
[IO.Directory]::CreateDirectory($target)|Out-Null
foreach($name in @('package.json','package-lock.json','dist','dist-electron','T3 Companion.ico')){Copy-Item -LiteralPath (Join-Path $root $name) -Destination $target -Recurse}
Push-Location $target
try{npm ci --omit=dev --no-audit --no-fund;if($LASTEXITCODE){throw 'Production npm install failed'}}finally{Pop-Location}
Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination $out
$zip="$out.zip"
& "$env:WINDIR\System32\tar.exe" -a -c -f $zip -C $release (Split-Path $out -Leaf)
if($LASTEXITCODE){throw 'ZIP creation failed'}
Get-Item -LiteralPath $zip | Select-Object FullName,Length
