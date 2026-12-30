@echo off
chcp 65001 >nul
title WISP VPN
if not exist "%~dp0app\node.exe" goto unpack
"%~dp0app\node.exe" "%~dp0app\setup.js"
pause
exit /b
:unpack
echo.
echo   Сначала распакуйте архив: правой кнопкой по нему, «Извлечь все».
echo   Потом запустите install.cmd из распакованной папки.
echo.
pause
