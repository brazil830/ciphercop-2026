# Regenerates the spoken radio reports in media/samples with the Windows SAPI voice (real speech audio, 16 kHz mono 16-bit).
$ErrorActionPreference = "Stop"
$out = Join-Path (Split-Path -Parent $PSScriptRoot) "media\samples"
New-Item -ItemType Directory -Force $out | Out-Null
Add-Type -AssemblyName System.Speech
$reports = [ordered]@{
    crowd_report         = "Large crowd gathering near the central bus stand, heavy congestion on the road."
    crime_scene_report   = "Robbery reported outside the Riverside Park Gate, suspect has left the area, please send a drone."
    protest_report       = "Protest march in progress near Town Hall, a large group is blocking the road."
    ambiguous_location   = "Crowd forming near Market Road, heavy congestion."
}
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
foreach ($name in $reports.Keys) {
    $s.SetOutputToWaveFile((Join-Path $out "$name.wav"), $fmt)
    $s.Speak($reports[$name])
    $s.SetOutputToNull()
}
$s.Dispose()
Write-Host "Wrote $($reports.Count) speech samples to $out"
