@echo off
title SharePay - Servidor
cd /d "%~dp0backend"

echo Iniciando o SharePay...
echo.

call venv\Scripts\activate.bat

start "" http://localhost:5000

python app.py

pause
