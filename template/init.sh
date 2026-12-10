#!/bin/bash
# SiSaaS — Environment & Gate Validator
# Run before every session. If this fails, do not proceed.

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

pass() { echo -e "${GREEN}✅ $1${NC}"; }
fail() { echo -e "${RED}❌ $1${NC}"; FAILED=1; }
warn() { echo -e "${YELLOW}⚠️  $1${NC}"; }

FAILED=0

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  SiSaaS — init.sh"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# ── 1. Required files exist ──────────────────────────────────────
echo "→ Checking required files..."

# Layout v2 keeps the harness machinery in .sisaas/; v1 projects keep it at the root.
# Resolve once, fall back once — the same rule every hook and the CLI already apply.
STATE_JSON=".sisaas/state.json"; [ -f "$STATE_JSON" ] || STATE_JSON="state.json"
CHECKPOINTS_MD=".sisaas/CHECKPOINTS.md"; [ -f "$CHECKPOINTS_MD" ] || CHECKPOINTS_MD="CHECKPOINTS.md"
[ -f "$STATE_JSON" ] && pass "$STATE_JSON exists" || fail "state.json missing (looked in .sisaas/ and ./)"
[ -f "AGENTS.md" ] && pass "AGENTS.md exists" || fail "AGENTS.md missing"
[ -f "$CHECKPOINTS_MD" ] && pass "$CHECKPOINTS_MD exists" || fail "CHECKPOINTS.md missing (looked in .sisaas/ and ./)"
[ -f ".sisaas/progress/current.md" ] && pass ".sisaas/progress/current.md exists" || fail ".sisaas/progress/current.md missing"

# ── 2. Read current phase and gate from state.json ───────────────
echo ""
echo "→ Reading state..."

if command -v node &> /dev/null; then
  CURRENT_PHASE=$(STATE_JSON="$STATE_JSON" node -e "const s=require('./' + process.env.STATE_JSON); console.log(s.current_phase)")
  PROJECT=$(STATE_JSON="$STATE_JSON" node -e "const s=require('./' + process.env.STATE_JSON); console.log(s.project || '(not set)')")
  echo "   Project:       $PROJECT"
  echo "   Current phase: $CURRENT_PHASE"
else
  warn "node not found — cannot read state.json. Install Node.js."
fi

# ── 3. Git check ─────────────────────────────────────────────────
echo ""
echo "→ Checking git..."

if command -v git &> /dev/null; then
  GIT_NAME=$(git config user.name 2>/dev/null || echo "")
  GIT_EMAIL=$(git config user.email 2>/dev/null || echo "")
  [ -n "$GIT_NAME" ] && pass "git user.name: $GIT_NAME" || fail "git user.name not configured"
  [ -n "$GIT_EMAIL" ] && pass "git user.email: $GIT_EMAIL" || fail "git user.email not configured"
else
  fail "git not installed"
fi

# ── 4. Harness 2 — check if dev environment is ready ─────────────
# Phases are NAMES. The numeric test that lived here (`-ge 11`) errored silently on a
# name (the 2>/dev/null ate it), read as false, and this whole block never ran again
# after the migration — the same failure class the pre-commit hook had. Membership,
# not arithmetic.
case "$CURRENT_PHASE" in
  implementation|testing|security|deploy|delivery|growth) IN_HARNESS_2=yes ;;
  *) IN_HARNESS_2=no ;;
esac
if [ "$IN_HARNESS_2" = "yes" ]; then
  echo ""
  echo "→ Harness 2 phase detected ($CURRENT_PHASE) — checking dev environment..."

  command -v node &> /dev/null && pass "node installed" || fail "node not installed"
  [ -f "package.json" ] && pass "package.json exists" || warn "package.json not found"
  [ -f ".env.local" ] || [ -f ".env" ] && pass ".env file exists" || warn ".env file not found"

  if [ -f "package.json" ] && command -v npm &> /dev/null; then
    echo "   Running tests..."
    # Never pipe a gate you intend to believe. `npm test ... | tail -3` returns TAIL's exit,
    # so a red suite was read as green here and nothing ever set FAILED — and `tail -3` ate
    # the count lines, so the output did not even carry the summary. This is the same defect
    # that shipped a stale CLI bundle in the harness itself on 2026-09-10 (`npm run build`
    # piped to `tail -3`), which is why check-cli-smoke.js exists. Capture the status first,
    # show the output second.
    TEST_LOG=$(mktemp)
    if npm test -- --passWithNoTests > "$TEST_LOG" 2>&1; then
      tail -3 "$TEST_LOG"
      pass "npm test"
    else
      TEST_EXIT=$?
      tail -20 "$TEST_LOG"
      fail "npm test exited $TEST_EXIT"
    fi
    rm -f "$TEST_LOG"
  fi

  # ── InsAIts security scanner ──────────────────────────────────
  echo ""
  echo "→ Checking InsAIts security scanner..."

  # `command -v python3` is not enough on Windows: the Microsoft Store ships a python3.exe
  # alias that sits on PATH and prints an install prompt instead of a version. Accept a
  # candidate only when it actually answers `--version` with "Python 3".
  PYTHON_BIN=""
  for candidate in python3 python py; do
    if command -v "$candidate" &> /dev/null && "$candidate" --version 2>&1 | grep -q "^Python 3"; then
      PYTHON_BIN="$candidate"; break
    fi
  done

  if [ -z "$PYTHON_BIN" ]; then
    warn "Python 3 not found — InsAIts security scanner disabled"
    warn "Install Python 3.9+ and run: pip install insa-its"
    warn "Then re-run init.sh to activate the scanner"
  else
    PYTHON_VERSION=$($PYTHON_BIN --version 2>&1 | grep -oE '[0-9]+\.[0-9]+' | head -1)
    pass "Python found: $($PYTHON_BIN --version 2>&1)"

    if $PYTHON_BIN -c "import insa_its" 2>/dev/null; then
      pass "insa-its installed — security scanner active"
      # An `export` here dies with this script's shell — the hooks are launched
      # by Claude Code, not by init.sh, so for MONTHS the wrapper short-circuited
      # on every call and the Python monitor never ran once. The flag has to
      # live where the hook's process can see it: .claude/settings.json "env",
      # which Claude Code applies to every hook it spawns.
      if command -v node >/dev/null 2>&1; then
        node -e "
          const fs = require('fs');
          const p = '.claude/settings.json';
          const s = JSON.parse(fs.readFileSync(p, 'utf-8'));
          s.env = s.env || {};
          if (s.env.SS_ENABLE_INSAITS !== '1') {
            s.env.SS_ENABLE_INSAITS = '1';
            fs.writeFileSync(p, JSON.stringify(s, null, 2) + '\n');
          }
        " && pass "SS_ENABLE_INSAITS=1 persisted in .claude/settings.json (restart Claude Code to apply)"
      fi
    else
      warn "insa-its not installed — security scanner disabled"
      warn "To enable: pip install insa-its"
      warn "Then re-run init.sh — scanner will activate automatically"
    fi
  fi
fi

# ── 5. Result ────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
if [ $FAILED -eq 0 ]; then
  echo -e "${GREEN}  ✅ Environment ready. Proceed.${NC}"
else
  echo -e "${RED}  ❌ Blockers found. Fix above before proceeding.${NC}"
  exit 1
fi
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
