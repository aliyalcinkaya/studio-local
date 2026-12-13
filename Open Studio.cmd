@echo off
cd /d "%~dp0"
py -3 -I -B start.py
if errorlevel 1 pause
