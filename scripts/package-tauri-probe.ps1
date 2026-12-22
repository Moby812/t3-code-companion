param([Parameter(Mandatory=$true)][string]$Executable,[Parameter(Mandatory=$true)][string]$VoiceRuntime)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$exec=(Resolve-Path -LiteralPath $Executable).Path
$voice=(Resolve-Path -LiteralPath $VoiceRuntime).Path
if((Get-Item -LiteralPath $exec).Extension -ne '.exe'){throw 'Expected Tauri Windows executable'}
$expected=@('whisper-cli.exe','ggml-tiny.bin','ggml-base.dll','ggml-cpu.dll','ggml.dll','SDL2.dll','whisper.dll','LICENSE.whisper.cpp.txt')
foreach($n in $expected){if(-not (Test-Path -LiteralPath (Join-Path $voice $n) -PathType Leaf)){throw "Missing $n"}}
if((Get-FileHash -LiteralPath (Join-Path $voice 'ggml-tiny.bin') -Algorithm SHA256).Hash -ne 'BE07E048E1E599AD46341C8D2A135645097A538221678B7ACDD1B1919C6E1B21'){throw 'Voice model hash mismatch'}
$version=(Get-Content -LiteralPath (Join-Path $root 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json).version
if((Get-Item -LiteralPath $exec).VersionInfo.ProductVersion -ne $version){throw "Expected Tauri version $version"}
$base=Join-Path $root 'tauri-probe\output'; $name="T3-Companion-Tauri-$version-"+(Get-Date -Format yyyyMMdd-HHmmss);$out=Join-Path $base $name
if(Test-Path -LiteralPath $out){throw 'Output already exists'}
[IO.Directory]::CreateDirectory((Join-Path $out 'voice-runtime'))|Out-Null
Copy-Item -LiteralPath $exec -Destination (Join-Path $out 'T3 Companion Tauri.exe')
foreach($n in $expected){Copy-Item -LiteralPath (Join-Path $voice $n) -Destination (Join-Path $out 'voice-runtime')}
Copy-Item -LiteralPath (Join-Path $root 'tauri-probe\README.md') -Destination (Join-Path $out 'README.md')
foreach($n in @('LICENSE.SDL2.txt','LICENSE.Whisper-model.txt')){Copy-Item -LiteralPath (Join-Path $root ('docs\'+$n)) -Destination $out}
$zip=$out+'.zip'; & "$env:WINDIR\System32\tar.exe" -a -c -f $zip -C $base $name
if($LASTEXITCODE){throw 'ZIP failed'}
[pscustomobject]@{Exe=(Join-Path $out 'T3 Companion Tauri.exe');ExeBytes=(Get-Item -LiteralPath (Join-Path $out 'T3 Companion Tauri.exe')).Length;ExpandedBytes=(Get-ChildItem -LiteralPath $out -Recurse -File | Measure-Object Length -Sum).Sum;Zip=$zip;ZipBytes=(Get-Item -LiteralPath $zip).Length;SHA256=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash}
