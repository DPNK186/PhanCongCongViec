@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo [LOI] Khong tim thay Node.js trong PATH. Vui long cai dat Node.js.
  pause
  exit /b 1
)
node "%~dp0scripts\deploy.js" %*
set EXIT_CODE=%ERRORLEVEL%
echo.
if not "%EXIT_CODE%"=="0" (
  echo Deploy that bai voi ma loi %EXIT_CODE%.
)
pause
exit /b %EXIT_CODE%
