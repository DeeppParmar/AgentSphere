@echo off
echo === Running AgentSphere Test & Verification Suites ===
cd py && python -m pytest -v && python benchmark.py && cd ..
if errorlevel 1 exit /b 1
set NODE_ENV=test
set PY_LOCAL_FALLBACK=1
cd backend && call npm test && node dist/scripts/capstone.js && node dist/scripts/incident-sim.js && node dist/scripts/backup-restore.js && cd ..
if errorlevel 1 exit /b 1
cd web && call npm run typecheck && cd ..
echo ALL CHECKS PASSED
