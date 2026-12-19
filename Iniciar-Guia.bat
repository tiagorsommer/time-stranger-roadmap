@echo off
chcp 65001 >nul
title Digimon Story: Time Stranger — Companion Auto-Sync
cd /d "%~dp0"
echo.
echo ============================================================
echo   DIGIMON STORY: TIME STRANGER — GUIA TÁTICO (AUTO-SYNC)
echo ============================================================
echo   Iniciando servidor local em http://localhost:4173 ...
echo   Mantenha esta janela aberta enquanto joga!
echo   (Toda vez que salvar no jogo, o guia atualiza sozinho)
echo   Para encerrar, basta fechar esta janela ou apertar Ctrl+C.
echo ============================================================
echo.
start "" "http://localhost:4173"
node companion.js %*
pause
