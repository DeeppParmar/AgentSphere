@echo off
echo === Starting AgentSphere (FastAPI + Next.js Unified Serverless) ===
start "AgentSphere-Py" /D "%~dp0py" python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
set PY_SERVICE_URL=http://127.0.0.1:8000
start "AgentSphere-Web" /D "%~dp0web" cmd /c "npm run start"
echo Web UI + Serverless API: http://localhost:3000
echo OpenAPI Docs: http://localhost:3000/api/docs
echo FastAPI Gateway: http://localhost:8000/health
