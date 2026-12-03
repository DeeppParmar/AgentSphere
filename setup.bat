@echo off
echo === AgentSphere Setup ===
if not exist .env copy .env.example .env
cd backend && call npm install && call npm run build && cd ..
cd web && call npm install && call npm run build && cd ..
cd py && python -m pip install -r requirements.txt && cd ..
echo Setup complete. Run start.bat to launch local production build.
