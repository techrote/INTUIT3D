@echo off
setlocal
cd /d "%~dp0"
title INTUIT3D Native Evaluation Workbench
echo.
echo  INTUIT3D - pinned OCCT 8.0.1 native evaluation
echo  Keep this window open. Open http://127.0.0.1:5173 after READY.
echo  Pair using the local URL and private session token shown below.
echo.
if not exist "runtime\node\node.exe" (
  echo The portable runtime is missing. Extract the entire ZIP and retry.
  if /I not "%~1"=="--smoke" pause
  exit /b 1
)
"runtime\node\node.exe" "evaluation\launch-native.mjs" %*
set "intuit_status=%ERRORLEVEL%"
if not "%intuit_status%"=="0" (
  echo Native launch failed. Retain this message and read START-HERE.md.
  echo Keep the pairing token private.
  if /I not "%~1"=="--smoke" pause
)
exit /b %intuit_status%
