@echo off
setlocal
cd /d "%~dp0"

if "%~1"=="" (
  echo Drag an X-Splat specimen folder or iteration_*.pickle checkpoint onto this file.
  echo The folder should contain the full joint checkpoint, not gaussians_xray.pickle.
  pause
  exit /b 1
)

where py >nul 2>nul
if %errorlevel%==0 (
  set PYTHON=py
) else (
  set PYTHON=python
)

echo.
echo Installing the two small CPU-only dependencies...
%PYTHON% -m pip install --user numpy plyfile
if errorlevel 1 (
  echo.
  echo Could not install Python packages. Check that Python is installed and on PATH.
  pause
  exit /b 1
)

echo.
echo Converting X-Splat checkpoint...
%PYTHON% "%~dp0convert_xsplat.py" --checkpoint "%~1" --output-dir "%~dp0afterimage_assets"
if errorlevel 1 (
  echo.
  echo Conversion failed. Make sure you dropped the full iteration_*.pickle checkpoint or its specimen folder.
  pause
  exit /b 1
)

echo.
echo Done. Load both PLY files from:
echo %~dp0afterimage_assets
pause
