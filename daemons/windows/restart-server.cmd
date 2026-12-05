@echo off
rem Restart the whole local pylon-server stack (daemon + gateway + framework) in one step.
rem Double-click it, or run it from any console (extra arguments go to "cli server --restart").
cd /d "%~dp0..\..\.."
call cli.cmd server --restart %*
if "%~1"=="" pause
