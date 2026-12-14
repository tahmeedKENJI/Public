#!/usr/bin/env bash
# Create a virtual environment, install the pinned dependencies, register a Jupyter kernel,
# and run the fast tests. Run from the repository root:   bash scripts/setup_env.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python3}"
"$PY" -m venv .venv
. .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m ipykernel install --user --name isac-uav --display-name "Python (isac-uav)"
python -m isac_uav env
python -m pytest tests -q
echo "Done. Activate with:  source .venv/bin/activate"
