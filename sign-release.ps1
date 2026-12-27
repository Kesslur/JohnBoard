param([switch]$DesktopOnly)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$parameters=New-Object System.Security.Cryptography.CspParameters
$parameters.ProviderType=24
$parameters.KeyContainerName='Kesslur.JohnBoard.Releases.1'
$parameters.Flags=[System.Security.Cryptography.CspProviderFlags]::UseExistingKey
$key=[System.Security.Cryptography.RSACryptoServiceProvider]::new($parameters)
try {
 if($key.ToXmlString($false) -cne (Get-Content release-public.xml -Raw).Trim()){throw 'Signing key mismatch'}
 $version=(Get-Content package.json -Raw|ConvertFrom-Json).version
 $assets=@('JohnBoard-Windows.zip')
 if(!$DesktopOnly){$assets+='JohnBoard-Host-Windows.zip'}
 foreach($name in $assets){
  $hash=(Get-FileHash -LiteralPath $name -Algorithm SHA256).Hash.ToLowerInvariant()
  $text="$version|$name|$hash"
  $signature=[Convert]::ToBase64String($key.SignData([Text.Encoding]::UTF8.GetBytes($text),'SHA256'))
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot "$name.sig"),"$text|$signature",[Text.Encoding]::ASCII)
 }
}finally{$key.Dispose()}
