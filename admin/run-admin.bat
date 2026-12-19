@echo off
setlocal
cd /d "%~dp0.."
echo Starting LOVERS GH local web server from:
echo %CD%
where py >nul 2>nul
if %errorlevel%==0 (
  start "LOVERS GH local server" cmd /k py -m http.server 8000
) else (
  where python >nul 2>nul
  if %errorlevel%==0 (
    start "LOVERS GH local server" cmd /k python -m http.server 8000
  ) else (
    echo Python was not found. Install Python 3 or start your existing local web server.
    pause
    exit /b 1
  )
)
timeout /t 2 /nobreak >nul
start "LOVERS GH Admin" http://localhost:8000/admin/login.html
echo.
echo Keep the server window open while using LOVERS GH Admin.
echo Stop the server with Ctrl+C in the server window.
endlocal
