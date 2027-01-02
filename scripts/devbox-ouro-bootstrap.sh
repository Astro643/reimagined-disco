#!/usr/bin/env bash
# ouro-llm remote bootstrap — idempotent. Runs ON the devbox via `devbox exec`.
#
# IMPORTANT: on macOS devboxes $HOME AND /opt/homebrew are EPHEMERAL — only
# /Volumes/devbox/workspace persists across instance restarts. Everything
# durable lives under $BASE there; brew packages reinstall each fresh boot.
#
# What it does (safe to re-run; no-ops when cached):
#   1. installs python3 + llama.cpp via brew (ephemeral — fast bottle pour)
#   2. downloads MiniCPM5-2B Q4_K_M into $BASE/hf (HF_HOME — persists)
#   3. writes $BASE/serve.sh + api-key + boot.sh
#   4. installs cloudflared (static binary, persists) — quick tunnel to :8080
#
# Auto-start across restarts is handled by a devbox SERVICE (control-plane,
# survives wipes) running boot.sh — see devbox-ouro.ps1.
set -euo pipefail

# Persistent workspace root on macOS devboxes; fall back to ~/workspaces on linux.
WORKSPACE_ROOT="/Volumes/devbox/workspace"
[ -d "$WORKSPACE_ROOT" ] || WORKSPACE_ROOT="$HOME/workspaces"
BASE="$WORKSPACE_ROOT/ouro-llm"
HF_HOME_DIR="$BASE/hf"
BIN_DIR="$BASE/bin"
PORT="${PORT:-8080}"
CTX="${CTX:-32768}"     # total KV
NP="${NP:-2}"            # parallel slots — ~16k ctx each, few users

mkdir -p "$BASE" "$HF_HOME_DIR" "$BIN_DIR"
export HF_HOME="$HF_HOME_DIR"

# --- brew packages (ephemeral on macOS — reinstall each fresh boot) --------------
BREW_PKGS=""
command -v python3 >/dev/null 2>&1 || BREW_PKGS="$BREW_PKGS python"
command -v llama-server >/dev/null 2>&1 || BREW_PKGS="$BREW_PKGS llama.cpp"
if [ -n "$BREW_PKGS" ]; then
  echo "[bootstrap] installing:$BREW_PKGS"
  if ! command -v brew >/dev/null 2>&1; then
    NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" || true
  fi
  BREW="$(command -v brew || echo /opt/homebrew/bin/brew)"
  "$BREW" install $BREW_PKGS || true
fi
LLAMA_SERVER="$(command -v llama-server || echo /opt/homebrew/bin/llama-server)"
[ -x "$LLAMA_SERVER" ] || { echo "[bootstrap] ERROR: llama-server not found" >&2; exit 1; }
echo "[bootstrap] llama-server: $LLAMA_SERVER"

python3 -m pip --version >/dev/null 2>&1 || python3 -m ensurepip --user >/dev/null 2>&1 || true

# --- model ----------------------------------------------------------------------
if ! python3 -c "import huggingface_hub" 2>/dev/null; then
  python3 -m pip install --user -q --break-system-packages huggingface_hub || \
    python3 -m pip install --user -q huggingface_hub
fi

python3 - <<'PY'
from huggingface_hub import hf_hub_download
p = hf_hub_download("openbmb/MiniCPM5-2B-GGUF", "MiniCPM5-2B-Q4_K_M.gguf")
print(f"[bootstrap] MiniCPM5-2B -> {p}")
PY

MODEL=$(ls "$HF_HOME_DIR"/hub/models--openbmb--MiniCPM5-2B-GGUF/snapshots/*/MiniCPM5-2B-Q4_K_M.gguf 2>/dev/null | head -1)
if [ -z "$MODEL" ]; then
  echo "[bootstrap] ERROR: MiniCPM5 GGUF not found under $HF_HOME_DIR" >&2
  exit 1
fi

# --- api key (persists on the volume) ---------------------------------------------
API_KEY_FILE="$BASE/api-key"
if [ ! -s "$API_KEY_FILE" ]; then
  if command -v openssl >/dev/null; then openssl rand -hex 24 > "$API_KEY_FILE"
  else head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$API_KEY_FILE"; fi
  chmod 600 "$API_KEY_FILE"
fi
API_KEY=$(cat "$API_KEY_FILE")

# --- serve.sh + boot.sh ------------------------------------------------------------
# brew llama.cpp + Metal (-ngl 99): ~8-12 tok/s gen on the M4 Pro devbox.
# --jinja enables the chat template; --min-p 0 avoids the repetitive-output
# filtering llama.cpp applies by default (model card requires it).
cat > "$BASE/serve.sh" <<EOF
#!/usr/bin/env bash
exec "$LLAMA_SERVER" \\
  -m "$MODEL" \\
  --host 127.0.0.1 --port $PORT \\
  --api-key "$API_KEY" \\
  -ngl 99 -c $CTX -np $NP --jinja --min-p 0.0
EOF
chmod +x "$BASE/serve.sh"

cat > "$BASE/boot.sh" <<EOF
#!/usr/bin/env bash
# Runs on every devbox boot via the devbox service. Re-runs the idempotent
# bootstrap (fast when cached), then execs the server in the foreground.
bash "$WORKSPACE_ROOT/ouro-llm-bootstrap.sh" && exec "$BASE/serve.sh"
EOF
chmod +x "$BASE/boot.sh"

# --- cloudflared quick tunnel (no account; URL changes each boot) ------------------
CF="$BIN_DIR/cloudflared"
if [ ! -x "$CF" ]; then
  echo "[bootstrap] installing cloudflared..."
  ARCH=$(uname -m); [ "$ARCH" = "arm64" ] && A=arm64 || A=amd64
  curl -fsSL -o "$BIN_DIR/cloudflared.tgz" \
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-$A.tgz"
  tar -xzf "$BIN_DIR/cloudflared.tgz" -C "$BIN_DIR" cloudflared
fi
if ! pgrep -f "cloudflared tunnel" >/dev/null 2>&1; then
  nohup "$CF" tunnel --url "http://localhost:$PORT" --no-autoupdate \
    > "$BASE/cloudflared.log" 2>&1 &
  sleep 12
fi
TUNNEL_URL=$(grep -o "https://[a-z0-9-]*\.trycloudflare\.com" "$BASE/cloudflared.log" 2>/dev/null | head -1 || true)
[ -n "$TUNNEL_URL" ] && echo "$TUNNEL_URL" > "$BASE/tunnel-url.txt"
echo "[bootstrap] tunnel URL: ${TUNNEL_URL:-<none yet — see $BASE/cloudflared.log>}"
echo "[bootstrap] done. BASE=$BASE"
