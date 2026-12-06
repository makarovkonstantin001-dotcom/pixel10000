@echo off
chcp 65001 >nul
title PIXEL 10000 - общий доступ
cd /d "%~dp0"

set "NODE=%~dp0runtime\node.exe"
if exist "%NODE%" goto nodeok

set "NODE=%LOCALAPPDATA%\Temp\opencode\node\node-v26.14.0-win-x64\node.exe"
if exist "%NODE%" goto nodeok

where node >nul 2>nul
if not errorlevel 1 (
  set "NODE=node"
  goto nodeok
)

echo.
echo  Node.js не найден.
echo  Положите node.exe в папку runtime рядом с этим файлом
echo  или установите Node.js с https://nodejs.org
echo.
pause
exit /b 1

:nodeok
set "TUNA=%~dp0runtime\tuna\tuna.exe"
set "SUBDOMAIN=clean-willow-3363"
set "PUBLIC=https://%SUBDOMAIN%.a.tuna.free"

echo.
echo  PIXEL 10000 - сайт с доступом из интернета
echo  -----------------------------------------
echo  На этом компьютере:  http://localhost:8080
echo  Для других устройств: %PUBLIC%
echo.

netstat -ano | findstr /C:":8080" | findstr /C:"LISTENING" >nul
if not errorlevel 1 (
  echo  Сервер уже запущен на порту 8080.
) else (
  echo  Запускаю сервер...
  start "PIXEL 10000 - сервер" "%NODE%" "server\server.js"
  timeout /t 2 /nobreak >nul
)

if not exist "%TUNA%" (
  echo.
  echo  Не найден клиент Tuna: runtime\tuna\tuna.exe
  echo  Публичная ссылка недоступна, сайт работает только локально.
  start "" "http://localhost:8080"
  pause
  exit /b 0
)

echo  Запускаю туннель...
start "PIXEL 10000 - туннель" "%TUNA%" http 8080 --subdomain=%SUBDOMAIN% --inspect=false
timeout /t 3 /nobreak >nul

start "" "http://localhost:8080"

echo.
echo  Готово. Ссылка для других устройств:
echo    %PUBLIC%
echo.
echo  При первом заходе в браузере Tuna покажет страницу подтверждения -
echo  нажмите "Посетить". Это защита бесплатного тарифа, дальше сайт
echo  открывается сразу.
echo.
echo  Не закрывайте окна "сервер" и "туннель", пока сайт нужен другим.
echo.
pause
