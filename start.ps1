$ErrorActionPreference = "Stop"
$pythonCmd = if (Get-Command python -ErrorAction SilentlyContinue) { "python" } elseif (Get-Command py -ErrorAction SilentlyContinue) { "py" } else { throw "Python 3.12+ is required on PATH." }
& $pythonCmd (Join-Path $PSScriptRoot "run.py") @args
