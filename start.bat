@echo off
setlocal
cd /d "%~dp0"
set "NODE_EXE=%~dp0tools\node-v22.14.0-win-x64\node.exe"
if exist "%NODE_EXE%" (
  "%NODE_EXE%" "%~dp0server.js"
) else (
  node "%~dp0server.js"
)
