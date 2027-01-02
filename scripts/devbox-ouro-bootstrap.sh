#!/usr/bin/env bash
# ouro-llm remote bootstrap — idempotent. Runs ON the devbox via `devbox exec`.
#
# IMPORTANT: on macOS devboxes $HOME is EPHEMERAL — only /Volumes/devbox/workspace
# persists across instance restarts. Everything lives under $BASE there.
#
# What it does (safe to re-run; no-ops when cached):
#   1. installs build tools via brew (ephemeral — reinstalls each fresh boot)
#   2. builds llama.cpp (ouro-arch) into $BASE/llama.cpp
#   3. downloads Ouro GGUFs into $BASE/hf (HF_HOME — persists)
#   4. writes $BASE/serve.sh + api-key + boot.sh
#   5. installs cloudflared (static binary, persists) — quick tunnel to :8080
#
# Auto-start across restarts is handled by a devbox SERVICE (control-plane,
# survives wipes) running boot.sh — see devbox-ouro.ps1.
set -euo pipefail

# Persistent workspace root on macOS devboxes; fall back to ~/workspaces on linux.
WORKSPACE_ROOT="/Volumes/devbox/workspace"
[ -d "$WORKSPACE_ROOT" ] || WORKSPACE_ROOT="$HOME/workspaces"
BASE="$WORKSPACE_ROOT/ouro-llm"
LLAMA="$BASE/llama.cpp"
SERVER_BIN="$LLAMA/build/bin/llama-server"
HF_HOME_DIR="$BASE/hf"
BIN_DIR="$BASE/bin"
PORT="${PORT:-8080}"
THREADS="${THREADS:-8}"
NP="${NP:-2}"          # parallel slots — ~16k ctx each, few users
CTX="${CTX:-32768}"     # total KV
LOOPS="${LOOPS:-2}"     # ouro.num_loops override (r2 = fastest)

mkdir -p "$BASE" "$HF_HOME_DIR" "$BIN_DIR"
export HF_HOME="$HF_HOME_DIR"

# --- build toolchain (ephemeral on macOS — brew reinstalls each fresh boot) ----
BREW_PKGS=""
for pair in "git:git" "cmake:cmake" "ninja:ninja" "python3:python"; do
  bin="${pair%%:*}"; pkg="${pair##*:}"
  command -v "$bin" >/dev/null 2>&1 || BREW_PKGS="$BREW_PKGS $pkg"
done
if [ -n "$BREW_PKGS" ]; then
  echo "[bootstrap] installing:$BREW_PKGS"
  if ! command -v brew >/dev/null 2>&1; then
    NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" || true
  fi
  BREW="$(command -v brew || echo /opt/homebrew/bin/brew)"
  "$BREW" install $BREW_PKGS || true
fi
python3 -m pip --version >/dev/null 2>&1 || python3 -m ensurepip --user >/dev/null 2>&1 || true

# --- llama.cpp build ------------------------------------------------------------
if [ ! -x "$SERVER_BIN" ]; then
  if [ ! -d "$LLAMA/.git" ]; then
    git clone --depth 50 --branch ouro-arch https://github.com/BrandeisPatrick/llama.cpp "$LLAMA"
  fi
  cmake -S "$LLAMA" -B "$LLAMA/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=OFF
  cmake --build "$LLAMA/build" --target llama-server -j"$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)"
fi
echo "[bootstrap] llama-server: $SERVER_BIN"

# --- models ----------------------------------------------------------------------
if ! python3 -c "import huggingface_hub" 2>/dev/null; then
  python3 -m pip install --user -q --break-system-packages huggingface_hub || \
    python3 -m pip install --user -q huggingface_hub
fi

python3 - <<PY
from huggingface_hub import snapshot_download
import glob
for repo in ("BrandeisPatrick/Ouro-2.6B-Thinking-GGUF",
             "BrandeisPatrick/Ouro-1.4B-Thinking-GGUF"):
    d = snapshot_download(repo, allow_patterns="*Q4_K_M*.gguf")
    hits = glob.glob(d + "/*.gguf")
    assert hits, f"no Q4_K_M gguf in {d}"
    print(f"[bootstrap] {repo} -> {hits[0]}")
PY

MODEL=$(ls "$HF_HOME_DIR"/hub/models--BrandeisPatrick--Ouro-2.6B-Thinking-GGUF/snapshots/*/*Q4_K_M*.gguf 2>/dev/null | head -1)
DRAFT=$(ls "$HF_HOME_DIR"/hub/models--BrandeisPatrick--Ouro-1.4B-Thinking-GGUF/snapshots/*/*Q4_K_M*.gguf 2>/dev/null | head -1)
if [ -z "$MODEL" ] || [ -z "$DRAFT" ]; then
  echo "[bootstrap] ERROR: GGUFs not found under $HF_HOME_DIR" >&2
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
cat > "$BASE/serve.sh" <<EOF
#!/usr/bin/env bash
export HF_HOME="$HF_HOME_DIR"
exec "$SERVER_BIN" \\
  -m "$MODEL" --model-draft "$DRAFT" \\
  --host 127.0.0.1 --port $PORT \\
  --api-key "$API_KEY" \\
  -ngl 0 -t $THREADS -c $CTX \\
  --cache-type-k q8_0 --cache-type-v q8_0 \\
  -np $NP \\
  --override-kv ouro.num_loops=int:$LOOPS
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
