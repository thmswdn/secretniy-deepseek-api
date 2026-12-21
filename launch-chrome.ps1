param([ValidateRange(1, 65535)][int]$Port = 9222)

$ErrorActionPreference = 'Stop'

$projectRoot = $PSScriptRoot
$profilePath = Join-Path $projectRoot 'chrome-profile'

$endpoint = "http://127.0.0.1:$port/json/version"

try {
    # Never attach the launcher to another project's browser.
    $listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -gt 0) {
        foreach ($listener in $listeners) {
            $browserProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
            $commandLine = [string]$browserProcess.CommandLine
            $profileArgument = [regex]::Match($commandLine, '(?:^|\s)--user-data-dir=(?:"(?<quoted>[^"]+)"|(?<plain>\S+))')
            $runningProfile = $profileArgument.Groups['quoted'].Value
            if (-not $runningProfile) { $runningProfile = $profileArgument.Groups['plain'].Value }
            if ($browserProcess.Name -ne 'chrome.exe' -or
                -not $runningProfile -or
                [System.IO.Path]::GetFullPath($runningProfile) -ine $profilePath) {
                throw "Port $port belongs to another application or Chrome profile. Choose another port, for example: start-chrome.cmd -Port 9223"
            }
        }
        $null = Invoke-RestMethod -Uri $endpoint -TimeoutSec 3
        Write-Host "Project Chrome is already running. Profile: $profilePath"
        exit 0
    }

    $chromeCandidates = @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
    )
    $chromePath = $chromeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $chromePath) {
        throw 'Google Chrome was not found. Install Chrome, then run start-chrome.cmd again.'
    }

    $null = New-Item -ItemType Directory -Path $profilePath -Force
    $deepseekUrl = 'https://chat.deepseek.com/'
    if ($env:DEEPSEEK_BASE_URL) {
        $deepseekUrl = $env:DEEPSEEK_BASE_URL
    }
    $parsedUrl = $null
    if (-not [Uri]::TryCreate($deepseekUrl, [UriKind]::Absolute, [ref]$parsedUrl) -or
        $parsedUrl.Scheme -notin @('http', 'https') -or $deepseekUrl.Contains('"')) {
        throw 'DEEPSEEK_BASE_URL must be an absolute HTTP or HTTPS URL.'
    }

    $chromeArguments = @(
        ('--user-data-dir="' + $profilePath + '"'),
        "--remote-debugging-port=$port",
        '--remote-debugging-address=127.0.0.1',
        '--no-first-run',
        '--no-default-browser-check',
        '--new-window',
        ('"' + $deepseekUrl + '"')
    )
    Start-Process -FilePath $chromePath -ArgumentList $chromeArguments -WorkingDirectory $projectRoot

    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $null = Invoke-RestMethod -Uri $endpoint -TimeoutSec 1
            $ready = $true
            break
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    if (-not $ready) {
        throw 'Chrome did not enable the debugging port. Close Chrome windows using this project profile and try again.'
    }
    Write-Host "Project Chrome is ready. Profile: $profilePath"
    Write-Host 'Sign in to DeepSeek in the opened window. Sessions are saved in this profile.'
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
