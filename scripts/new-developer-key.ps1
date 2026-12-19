param([Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference='Stop'
$dir=[IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $dir -Force|Out-Null
$key=[Security.Cryptography.ECDsa]::Create([Security.Cryptography.ECCurve+NamedCurves]::nistP256)
try {
  $path=Join-Path $dir 'developer.dpapi'
  if(Test-Path $path){throw 'Key already exists'}
  $bytes=$key.ExportPkcs8PrivateKey()
  try {
    $encrypted=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes($path,$encrypted)
  } finally {[Array]::Clear($bytes,0,$bytes.Length)}
  $public=$key.ExportParameters($false).Q
  [IO.File]::WriteAllText((Join-Path $dir 'developer-public.txt'),[Convert]::ToBase64String([byte[]](@(69,67,83,49,32,0,0,0)+$public.X+$public.Y)))
} finally {$key.Dispose()}

