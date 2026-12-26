@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 중1-1 수학 학습 플래너 서버를 시작합니다...
start "" http://localhost:3000
node server.js
pause
