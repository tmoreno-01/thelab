@echo off
setlocal
cd /d "%~dp0"

if "%~1"=="" (
  echo Drag an X-Splat specimen folder or iteration_*.pickle checkpoint onto this file.
  echo Use a full joint checkpoint, not gaussians_xray.pickle.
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
echo Installing NumPy (the converter writes PLY files directly)...
%PYTHON% -m pip install --user numpy
if errorlevel 1 (
  echo.
  echo Could not install NumPy. Check that Python is installed and on PATH.
  pause
  exit /b 1
)

echo.
echo Converting X-Splat checkpoint...
%PYTHON% "%~dp0convert_xsplat.py" --checkpoint "%~1" --output-dir "%~dp0afterimage_assets"
if errorlevel 1 (
  echo.
  echo Conversion failed. Drop the full iteration_*.pickle checkpoint or its specimen folder.
  pause
  exit /b 1
)

echo.
echo Done. Load both PLY files from:
echo %~dp0afterimage_assets
pause
