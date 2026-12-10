
@echo off
title Inicializador do Projeto

:: Abre o frontend na raiz do projeto
start "Frontend - PNPM" cmd /k "cd /d "%~dp0" && pnpm dev"

:: Abre o backend dentro da pasta server
start "Backend - NPM" cmd /k "cd /d "%~dp0server" && npm run dev"

exit