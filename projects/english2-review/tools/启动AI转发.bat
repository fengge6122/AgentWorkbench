@echo off
chcp 65001 >nul
title DeepSeek 本地转发 (AI 兜底通道)
cd /d "%~dp0"
echo.
echo   正在启动本地转发…窗口出现 READY 就表示成功
echo.
python "%~dp0ai_bridge.py"
echo.
echo 服务已退出。按任意键关闭窗口。
pause >nul
