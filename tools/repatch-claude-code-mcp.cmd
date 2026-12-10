@echo off
setlocal
node "%~dp0patch-claude-code-mcp.mjs" %*
exit /b %errorlevel%
