$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$flags=@('/nologo','/platform:x64','/target:winexe','/reference:System.ServiceProcess.dll','/reference:System.Security.dll')
& $csc @flags /win32icon:public/JohnBoard.ico /out:JohnBoardHost.exe /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /resource:release-public.xml,JohnBoard.ReleaseKey Updates.cs HostLauncher.cs
if($LASTEXITCODE){throw "Host build failed"}
& $csc @flags /define:TEST /out:HostTest.exe /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /resource:release-public.xml,JohnBoard.ReleaseKey Updates.cs HostLauncher.cs
if($LASTEXITCODE){throw "Host test build failed"}
$test=Start-Process -FilePath .\HostTest.exe -ArgumentList '--test-worker' -PassThru -WindowStyle Hidden -Wait
if($test.ExitCode){throw "Worker test failed"}
Write-Output 'Background worker passed'
