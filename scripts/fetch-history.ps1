Param(
  [string]$OutFile = 'public/data/historical.json',
  [ValidateSet('1y', '2y', '5y', '10y', 'max')][string]$DailyRange = '10y',
  [string]$IntradayRange = '60d'
)

# Public, unauthenticated historical candles for research/demo use only.
# Source: Yahoo Finance chart API. Not a broker feed and not suitable for trading decisions.
# DailyRange selects the archived history length used for the walk-forward test.
$ErrorActionPreference = 'Stop'
$headers = @{ 'User-Agent' = 'Mozilla/5.0 (research-prototype)' }
$symbols = @(
  @{ key = 'NIFTY 50';    yahoo = '%5ENSEI' },
  @{ key = 'BANK NIFTY';  yahoo = '%5ENSEBANK' }
)
$ranges = @(
  @{ key = 'daily'; interval = '1d'; range = $DailyRange },
  @{ key = 'intraday15'; interval = '15m'; range = $IntradayRange }
)

$result = [ordered]@{
  source = 'Yahoo Finance chart API (public, unauthenticated)'
  sourceUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/'
  fetchedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  dailyRange = $DailyRange
  intradayRange = $IntradayRange
  licenseNote = 'Research/educational prototype only. Delayed/unverified public data; not market data for trading or a broker quote.'
  symbols = [ordered]@{}
}

foreach ($symbol in $symbols) {
  $entry = [ordered]@{ yahooSymbol = [Uri]::UnescapeDataString($symbol.yahoo) }
  foreach ($range in $ranges) {
    $url = "https://query1.finance.yahoo.com/v8/finance/chart/$($symbol.yahoo)?range=$($range.range)&interval=$($range.interval)"
    $response = Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 40
    $chartResult = $response.chart.result[0]
    $timestamps = $chartResult.timestamp
    $quote = $chartResult.indicators.quote[0]
    $rows = [System.Collections.Generic.List[object]]::new()
    for ($i = 0; $i -lt $timestamps.Count; $i++) {
      $close = $quote.close[$i]
      if ($null -eq $close -or $null -eq $quote.open[$i] -or $null -eq $quote.high[$i] -or $null -eq $quote.low[$i]) { continue }
      $volume = if ($null -ne $quote.volume[$i]) { [int64]$quote.volume[$i] } else { 0 }
      $rows.Add(@(
        [int64]$timestamps[$i],
        [math]::Round([double]$quote.open[$i], 2),
        [math]::Round([double]$quote.high[$i], 2),
        [math]::Round([double]$quote.low[$i], 2),
        [math]::Round([double]$close, 2),
        $volume
      ))
    }
    $entry[$range.key] = $rows.ToArray()
    Write-Host "$($symbol.key) $($range.key): $($rows.Count) candles"
  }
  $result.symbols[$symbol.key] = $entry
}

$directory = Split-Path -Parent $OutFile
if (-not (Test-Path $directory)) { New-Item -ItemType Directory -Path $directory | Out-Null }
$json = $result | ConvertTo-Json -Depth 12 -Compress
[System.IO.File]::WriteAllText((Join-Path (Get-Location) $OutFile), $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Wrote $OutFile ($($json.Length) chars)"
