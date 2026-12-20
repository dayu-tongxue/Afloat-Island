param(
    [Parameter(Mandatory)][string]$Target,
    [Parameter(Mandatory)][ValidateSet('detect','close','force')][string]$Action
)
$ErrorActionPreference = 'Stop'
try {
    $targetPath = [IO.Path]::GetFullPath($Target)
    $processName = [IO.Path]::GetFileNameWithoutExtension($targetPath)
    $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $targetProcesses = @(
        foreach ($candidate in Get-Process -Name $processName -ErrorAction SilentlyContinue) {
            $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($candidate.Id)"
            if (-not $owner) { continue }
            $identity = Invoke-CimMethod -InputObject $owner -MethodName GetOwnerSid
            if ($identity.ReturnValue -ne 0) { throw 'Cannot verify process owner.' }
            if ($identity.Sid -ne $sid) { continue }
            # Block other installations because historical uninstallers close by process name.
            if ($candidate.SessionId -ne $session -or -not $candidate.Path -or
                -not [string]::Equals([IO.Path]::GetFullPath($candidate.Path),$targetPath,[StringComparison]::OrdinalIgnoreCase)) {
                throw 'Another installation is active.'
            }
            $candidate
        }
    )
    if ($targetProcesses.Count -eq 0) { exit 0 }
    if ($Action -eq 'detect') { exit 10 }
    foreach ($candidate in $targetProcesses) {
        if ($candidate.HasExited) { continue }
        $null = $candidate.Handle
        if ($candidate.HasExited) { continue }
        if (-not [string]::Equals([IO.Path]::GetFullPath($candidate.Path),$targetPath,[StringComparison]::OrdinalIgnoreCase)) { exit 20 }
        if ($Action -eq 'force') { $candidate.Kill() }
        else { $null = $candidate.CloseMainWindow() }
    }
    foreach ($candidate in $targetProcesses) {
        if (-not $candidate.HasExited -and -not $candidate.WaitForExit(5000)) { exit 11 }
    }
    exit 0
} catch {
    exit 20
}
