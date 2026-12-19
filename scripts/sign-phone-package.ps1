param(
  [Parameter(Mandatory)][string]$Worker,
  [Parameter(Mandatory)][string]$Desktop,
  [Parameter(Mandatory)][string]$Safari,
  [Parameter(Mandatory)][string]$Version,
  [Parameter(Mandatory)][string]$SigningKey,
  [Parameter(Mandatory)][string]$Output,
  [ValidateSet("island.phone-transfer","island.translation")][string]$PluginId="island.phone-transfer"
)
$ErrorActionPreference='Stop'
if($Version -notmatch '^\d+\.\d+\.\d+$'){throw 'Expected a numeric three-part version.'}
$keyPath=(Resolve-Path -LiteralPath $SigningKey).Path
$key=[Security.Cryptography.ECDsa]::Create()
try{
    if($keyPath.EndsWith('.dpapi',[StringComparison]::OrdinalIgnoreCase)){
    $bytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyPath),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    try{$read=0;$key.ImportPkcs8PrivateKey($bytes,[ref]$read)}finally{[Array]::Clear($bytes,0,$bytes.Length)}
  }else{$key.ImportFromPem([IO.File]::ReadAllText($keyPath))}
  if($key.KeySize -ne 256 -or $key.ExportParameters($false).Curve.Oid.Value -ne '1.2.840.10045.3.1.7'){throw 'Expected an ECDSA P-256 key.'}
  $workerBytes=[IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Worker).Path)
  $desktopBytes=[IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Desktop).Path)
  $safariBytes=[IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Safari).Path)
  function Hash([byte[]]$bytes){[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()}
  $manifest=[Text.Encoding]::UTF8.GetBytes((@{
    id=$PluginId;version=$Version;arch='x86_64';api=1;kind='native'
    capabilities=@(if($PluginId -eq "island.translation"){"translation.online"}else{"phone-transfer.lan"})
    worker_sha256=(Hash $workerBytes);desktop_sha256=(Hash $desktopBytes);safari_sha256=(Hash $safariBytes)
  } | ConvertTo-Json -Compress))
  $domain=[Text.Encoding]::ASCII.GetBytes("Island Rebuild phone plugin v1`0")
  $signature=$key.SignData([byte[]]($domain+$manifest),[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.DSASignatureFormat]::IeeeP1363FixedFieldConcatenation)
  $envelope=@{
    manifest=[Convert]::ToBase64String($manifest);signature=[Convert]::ToBase64String($signature)
    worker=[Convert]::ToBase64String($workerBytes);desktop=[Convert]::ToBase64String($desktopBytes);safari=[Convert]::ToBase64String($safariBytes)
  } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output),$envelope)
  $public=$key.ExportParameters($false).Q
  [Convert]::ToBase64String([byte[]](@(69,67,83,49,32,0,0,0)+$public.X+$public.Y))
}finally{$key.Dispose()}
