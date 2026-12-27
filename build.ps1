$ErrorActionPreference="Stop"
$dir="$HOME\.nuget\packages\microsoft.web.webview2\1.0.4314.35"
Copy-Item "$dir\lib\net462\Microsoft.Web.WebView2.Core.dll","$dir\lib\net462\Microsoft.Web.WebView2.WinForms.dll","$dir\runtimes\win-x64\native\WebView2Loader.dll" .
Copy-Item "$dir\LICENSE.txt" WebView2-LICENSE.txt
& C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /platform:x64 /win32icon:public/JohnBoard.ico /win32manifest:Desktop.manifest /out:JohnBoard.exe /reference:Microsoft.Web.WebView2.Core.dll /reference:Microsoft.Web.WebView2.WinForms.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /resource:release-public.xml,JohnBoard.ReleaseKey Updates.cs DesktopUpdates.cs Desktop.cs WindowFrame.cs
if($LASTEXITCODE){throw "Desktop build failed"}
