@echo off
setlocal
cd /d "%~dp0"

echo === Rolimons Extension App-Export native host installer ===
echo.
echo 1. Open chrome://extensions
echo 2. Enable Developer mode, Load unpacked -^> select this "Rolimons Extension" folder
echo 3. Copy the extension ID (32 letters, top of the extension card)
echo.
set /p EXT_ID=Paste the extension ID here:
if "%EXT_ID%"=="" (
    echo No extension ID entered. Aborting.
    pause
    exit /b 1
)

set "MANIFEST=%~dp0rolimons_sync.json"
set "RUNNER=%~dp0run_host.bat"

> "%MANIFEST%" (
    echo {
    echo   "name": "rolimons_sync",
    echo   "description": "Rolimons Extension App Export sync",
    echo   "path": "%RUNNER:\=\\%",
    echo   "type": "stdio",
    echo   "allowed_origins": [ "chrome-extension://%EXT_ID%/" ]
    echo }
)

reg add HKCU\Software\Google\Chrome\NativeMessagingHosts\rolimons_sync /ve /d "%MANIFEST%" /f
rem Chrome forks / other browsers read different hives - register everywhere.
for %%H in (
    "HKCU\Software\Chromium\NativeMessagingHosts"
    "HKCU\Software\WOW6432Node\Google\Chrome\NativeMessagingHosts"
    "HKCU\Software\Microsoft\Edge\NativeMessagingHosts"
    "HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts"
    "HKLM\SOFTWARE\Google\Chrome\NativeMessagingHosts"
    "HKLM\SOFTWARE\WOW6432Node\Google\Chrome\NativeMessagingHosts"
) do reg add "%%~H\rolimons_sync" /ve /d "%MANIFEST%" /f >nul 2>&1

echo.
echo Installed (all browser hives).
echo   Manifest : %MANIFEST%
echo Restart Chrome so it picks up the registration, then reload the extension.
pause
