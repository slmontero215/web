@echo off
cd /d "%~dp0"
title Turnos Ortopedia Neo
echo Abriendo http://localhost:3000/personal  (dejar esta ventana abierta mientras se usa el sistema)
start "" http://localhost:3000/personal
node server.js
pause
