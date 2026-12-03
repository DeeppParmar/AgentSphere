@echo off
echo Stopping AgentSphere processes...
taskkill /FI "WINDOWTITLE eq AgentSphere-Py*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq AgentSphere-Web*" /T /F >nul 2>&1
echo Done.
