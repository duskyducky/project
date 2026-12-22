@echo off
setlocal
cd /d "%~dp0"
echo ============================================
echo   Project D_D - Windows build
echo ============================================

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist bin\rclone.exe goto havercl
echo Downloading rclone...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest https://downloads.rclone.org/rclone-current-windows-amd64.zip -OutFile rclone.zip; Expand-Archive rclone.zip -DestinationPath rclone_tmp -Force; Copy-Item (Get-ChildItem rclone_tmp -Recurse -Filter rclone.exe | Select-Object -First 1).FullName bin\rclone.exe; Remove-Item rclone.zip, rclone_tmp -Recurse -Force"
if not exist bin\rclone.exe goto norclone
:havercl

net session >nul 2>&1
if errorlevel 1 echo Tip: if the build stops with the error Cannot create symbolic link, right-click this file and choose Run as administrator, or turn on Developer Mode in Windows settings.

echo Installing build tools...
call npm install
if errorlevel 1 goto fail
echo Building the installer...
call npm run dist
if errorlevel 1 goto fail

echo.
echo Done! Your installer is in the "dist" folder: ProjectDD-Setup.exe
start "" "%~dp0dist"
pause
exit /b 0

:nonode
echo Node.js is not installed. Opening the download page.
echo Install the LTS version, then double-click this file again.
start https://nodejs.org
pause
exit /b 1

:norclone
echo Could not download rclone. Check your internet connection, or download rclone.exe
echo from https://rclone.org/downloads and put it in the bin folder, then run this again.
pause
exit /b 1

:fail
echo.
echo The build failed. Scroll up to see the error message.
pause
exit /b 1
