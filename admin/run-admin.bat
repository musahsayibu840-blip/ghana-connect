@echo off
setlocal
cd /d "%~dp0.."
echo Starting LOVERS GH local web server...
echo Open http://localhost:8000/admin/login.html
start "LOVERS GH Admin" http://localhost:8000/admin/login.html
where py >nul 2>nul
if %errorlevel%==0 (
  py -m http.server 8000
) else (
  where python >nul 2>nul
  if %errorlevel%==0 (
    python -m http.server 8000
  ) else (
    echo Python was not found. Install Python 3 or use another local HTTP server.
    pause
  )
)
endlocal
