@echo off
rem ============================================================================
rem  RusNet run (Windows)
rem
rem  Double-click for a menu (MAT-T67, MAT-T564):
rem    1) Release - build and deploy BOTH halves (run.ps1, what /release does;
rem       each half rebuilds only when its sources changed) and open nothing:
rem         Windows app -> <Release folder>\RusNet\Windows
rem         Python app  -> <Release folder>\RusNet\Python
rem       Extra arguments go to run.ps1.
rem    2) Run - open the deployed RusNet.Viewer.exe without redeploying
rem       (deploying first if nothing is deployed yet).
rem    3) Quit - Q works too.  12 = Release, then Run.
rem ============================================================================
setlocal EnableExtensions
cd /d "%~dp0"
set "APP_EXE="
for /f "usebackq delims=" %%p in (`powershell -NoProfile -ExecutionPolicy Bypass -Command ". '%~dp0..\mindattic-agent-standard\shared\paths.ps1'; Get-MindAtticRelease"`) do set "APP_EXE=%%p\RusNet\Windows\RusNet.Viewer.exe"

echo.
echo   RusNet
echo     1^) Release  Build Release and deploy it (what /release does)
echo     2^) Run      Start the deployed viewer
echo     3^) Quit
echo     12 = Release, then Run.
echo.
:menu
set "PICK="
set /p "PICK=  Choose: "
if not defined PICK exit /b 0
set "PICK=%PICK: =%"
if not defined PICK exit /b 0
if "%PICK%"=="1" goto release
if "%PICK%"=="2" goto run
if "%PICK%"=="12" goto releaserun
if "%PICK%"=="21" goto releaserun
if "%PICK%"=="3" exit /b 0
if /i "%PICK%"=="q" exit /b 0
echo   Pick 1, 2, 12 or 3.
goto menu

:release
set "LAUNCH="
goto deploy

:releaserun
set "LAUNCH=-Launch"

:deploy
where powershell >nul 2>nul
if errorlevel 1 (
  echo ERROR: PowerShell was not found; cannot run run.ps1.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %LAUNCH% %*
set "RC=%ERRORLEVEL%"
echo.
if "%RC%"=="0" ( echo All done. ) else ( echo Release did not complete ^(exit %RC%^). )
pause
exit /b %RC%

:run
if not exist "%APP_EXE%" (
  echo RusNet is not deployed yet - deploying it first.
  goto releaserun
)
start "RusNet" "%APP_EXE%"
exit /b 0
