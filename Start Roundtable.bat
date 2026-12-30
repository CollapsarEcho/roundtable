@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "launcher=py -3"
py -3 -c "import sys; sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 goto launch
set "launcher=python"
python -c "import sys; sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 goto launch
echo Roundtable needs Python 3.9 or later for Windows.
echo Install Python from https://www.python.org/downloads/windows/
echo Select "Add Python to PATH" during setup, then double-click this file again.
popd
pause
exit /b 1

:launch
%launcher% -B -X utf8 roundtable.py --board "%USERPROFILE%\.local\share\roundtable-board" --browser %*
set "result=%errorlevel%"
popd
if not "%result%"=="0" pause
exit /b %result%
