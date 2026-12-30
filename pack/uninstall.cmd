@echo off
chcp 65001 >nul
title WISP VPN
reg delete "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.wisp.browser" /f >nul 2>nul
reg delete "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.wisp.browser" /f >nul 2>nul
rmdir /s /q "%LOCALAPPDATA%\WISP-VPN" 2>nul
if exist "%LOCALAPPDATA%\WISP-VPN" goto busy
echo.
echo   WISP VPN удалён с компьютера.
echo.
pause
exit /b
:busy
echo.
echo   Часть файлов занята. Удалите расширение в браузере, закройте браузер и запустите ещё раз.
echo.
pause
