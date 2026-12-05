@echo off
set PORTAL_PORT=8780
if not "%~1"=="" set PORTAL_PORT=%~1

echo Configuring Windows Firewall for OB-Gyne Clinic Server (TCP %PORTAL_PORT% and UDP 5353)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-windows-firewall.ps1" -PortalPort %PORTAL_PORT%
if %ERRORLEVEL% NEQ 0 (
  echo Failed to configure Windows Firewall. Please run as Administrator.
  exit /b %ERRORLEVEL%
)
echo Done.
