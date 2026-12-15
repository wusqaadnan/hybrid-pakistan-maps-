@echo off
title TomTom key - Hybrid Pakistan Maps
cd /d "%~dp0"
echo.
echo  Pehle developer.tomtom.com par Keys mein apni key COPY karein, phir yeh file chalayein.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\set_tomtom_key.ps1"
echo.
pause
