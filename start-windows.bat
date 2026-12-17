@echo off
setlocal
set "PORT=8765"
set "ROOT=%~dp0"
where py >nul 2>nul
if %errorlevel%==0 goto use_py
where python >nul 2>nul
if %errorlevel%==0 goto use_python
echo Python 3 is required. Install Python 3, then run this file again.
pause
exit /b 1

:use_py
echo K-Snake X11 Mouse Inspector: http://127.0.0.1:%PORT%/
echo Press Ctrl+C to stop the local server.
py -3 -u -m http.server %PORT% --bind 127.0.0.1 --directory "%ROOT%"
exit /b %errorlevel%

:use_python
echo K-Snake X11 Mouse Inspector: http://127.0.0.1:%PORT%/
echo Press Ctrl+C to stop the local server.
python -u -m http.server %PORT% --bind 127.0.0.1 --directory "%ROOT%"
exit /b %errorlevel%
