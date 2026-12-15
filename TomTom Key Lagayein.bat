@echo off
title TomTom key - Hybrid Pakistan Maps
cd /d "%~dp0"
echo.
echo  TomTom ki API key yahan paste karein (right-click ya Ctrl+V), phir Enter dabayein.
echo  Key sirf is computer par save hogi: server\data\tomtom_key.txt
echo  Key hatane ke liye kuch likhe baghair Enter dabayein.
echo.
set "KEY="
set /p "KEY=Key: "
if not exist "server\data" mkdir "server\data"
if "%KEY%"=="" (
  if exist "server\data\tomtom_key.txt" del "server\data\tomtom_key.txt"
  echo.
  echo  Key hata di gayi. Live traffic band rahega.
) else (
  > "server\data\tomtom_key.txt" echo %KEY%
  echo.
  echo  Key save ho gayi.
)
echo  Ab "Website Kholein.bat" band karke dobara kholein, taa ke server nayi key parh le.
echo.
pause
