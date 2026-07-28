@echo off
title SharePay
cd /d "%~dp0backend"
echo Iniciando o SharePay...
call venv\Scripts\activate.bat
start "" http://localhost:5000
python app.py
pause
