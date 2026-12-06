@echo off
chcp 65001 >nul
title PIXEL 10000 - сервер
cd /d "%~dp0"

set "NODE=%~dp0runtime\node.exe"
if exist "%NODE%" goto run

set "NODE=%LOCALAPPDATA%\Temp\opencode\node\node-v26.14.0-win-x64\node.exe"
if exist "%NODE%" goto run

where node >nul 2>nul
if not errorlevel 1 (
  set "NODE=node"
  goto run
)

echo.
echo  Node.js не найден.
echo  Положите node.exe в папку runtime рядом с этим файлом
echo  или установите Node.js с https://nodejs.org
echo.
pause
exit /b 1

:run
echo.
echo  Запускаю сервер PIXEL 10000...
echo  Сайт откроется в браузере: http://localhost:8080
echo  Не закрывайте это окно, пока пользуетесь сайтом.
echo.
start "" "http://localhost:8080"
"%NODE%" "server\server.js"
pause
