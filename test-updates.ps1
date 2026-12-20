$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
.\node.exe test-update.cjs
if($LASTEXITCODE){throw 'Feed tests failed'}
$test=Join-Path $env:TEMP ("jb-update-test-"+[guid]::NewGuid()+".cs")
try{
 (Get-Content Updates.cs -Raw) -replace 'AssemblyVersion\("[0-9.]+"\)','AssemblyVersion("1.0.0.0")' | Set-Content -LiteralPath $test
 & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /platform:x64 /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /resource:release-public.xml,JohnBoard.ReleaseKey /out:UpdateTests.exe $test UpdateTests.cs
 if($LASTEXITCODE){throw 'Update test build failed'}
 .\UpdateTests.exe
 if($LASTEXITCODE){throw 'Update tests failed'}
}finally{Remove-Item -LiteralPath $test}
