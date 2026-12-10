#!/usr/bin/env bash
# SiSaaS — Plugin Installer
# Installs global skills and optionally the CLI
#
# Usage:
#   ./install.sh           Install skills only
#   ./install.sh --cli     Install skills + build and link CLI globally
#   ./install.sh --all     Install skills + CLI + copy template to plugin dir

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILLS_DIR="$HOME/.claude/skills"
PLUGIN_DIR="$HOME/.claude/plugins/sisaas"

# ── Colors ──────────────────────────────────────────────────────────────────
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
GRAY='\033[0;37m'
NC='\033[0m'
ok()   { echo -e "${GREEN}  ✅ $1${NC}"; }
warn() { echo -e "${YELLOW}  ⚠️  $1${NC}"; }
info() { echo -e "${GRAY}     $1${NC}"; }

echo ""
echo "SiSaaS — Plugin Installer"
echo "────────────────────────────────────────"

# ── 1. Install as a Claude Code plugin ───────────────────────────────────────
# SiSaaS is a real plugin now (.claude-plugin/plugin.json + agents/ + skills/ +
# hooks/hooks.json). Installing it as a *skills-directory plugin* under
# ~/.claude/skills/sisaas/ makes Claude Code auto-load it every session — no
# marketplace, no publishing, no per-skill copying.
#
# The per-skill copy loop this replaced was the source of the drift problem:
# ~/.claude/skills/ss-run/ and repo skills/ss-run/ were two editable copies with
# nothing detecting divergence. Now there is one.
echo ""
echo "Installing SiSaaS plugin..."
mkdir -p "$SKILLS_DIR"

# Remove the legacy per-skill copies — they would shadow the plugin versions and
# reintroduce exactly the drift this migration removes.
#
# Derived, not listed: any ss-* directory without a .claude-plugin/ inside is a
# leftover copy. The list this replaced needed editing every time a skill was
# added, and could never name a skill that had been DELETED from the repo —
# which is the case that matters, because a deleted skill left installed keeps
# answering to a name that no longer has a definition.
legacy_removed=0
for dir in "$SKILLS_DIR"/ss-*; do
  [ -d "$dir" ] || continue
  if [ ! -e "$dir/.claude-plugin" ]; then
    rm -rf "$dir"
    legacy_removed=$((legacy_removed + 1))
  fi
done
[ "$legacy_removed" -gt 0 ] && ok "Removed $legacy_removed legacy per-skill copies (now provided by the plugin)"

rm -rf "$SKILLS_DIR/sisaas"
mkdir -p "$SKILLS_DIR/sisaas"
for item in .claude-plugin agents skills hooks scripts skills-manifest.json; do
  src="$SCRIPT_DIR/$item"
  [ -e "$src" ] && cp -r "$src" "$SKILLS_DIR/sisaas/"
done
ok "Plugin installed: $SKILLS_DIR/sisaas"
info "Skills load namespaced as /sisaas:ss-run, /sisaas:ss-new, …"
info "Agents (24) and hooks (11) load from the plugin — no per-project reinstall"

if command -v claude &>/dev/null; then
  if claude plugin validate "$SCRIPT_DIR" >/dev/null 2>&1; then
    ok "Plugin manifest validated"
  else
    warn "claude plugin validate reported problems — run it manually to see them"
  fi
fi

# ── 2a. Required skills — verify, don't install ──────────────────────────────
# These ship inside Claude Code plugins, so `npx skills add` cannot fetch them.
# The declarations live in agents/ AND in template/docs/process/phases/ — both
# scanned by check-skill-contract. If these are missing, the harness degrades
# silently. Source of truth: skills-manifest.json
echo ""
echo "Verifying required skills..."

missing_required=0
while IFS='|' read -r name install_cmd; do
  [ -z "$name" ] && continue
  if [ -d "$SKILLS_DIR/$name" ] || [ -L "$SKILLS_DIR/$name" ]; then
    ok "Required: $name"
  else
    warn "MISSING: $name — required by the harness"
    info "Install with: $install_cmd"
    missing_required=$((missing_required + 1))
  fi
done < <(node -e '
  const m = require("./skills-manifest.json").required;
  for (const [k, v] of Object.entries(m)) {
    if (k.startsWith("_")) continue;
    console.log([k, v.install].join("|"));
  }
' 2>/dev/null)

if [ "$missing_required" -gt 0 ]; then
  echo ""
  warn "$missing_required required skill(s) missing — install them before running any phase"
  info "sisaas doctor and Phase 0 pre-flight will re-check and block the gate until resolved"
fi

# ── 2b. Base ecosystem skills ────────────────────────────────────────────────
# Only skills actually wired to a phase agent. Everything else is conditional
# and gets installed in Phase 0 once Phase 4 has decided the stack — see
# skills-manifest.json "conditional".
echo ""
echo "Installing base ecosystem skills..."

if command -v npx &>/dev/null; then
  while IFS= read -r skill; do
    [ -z "$skill" ] && continue
    skill_name="${skill##*@}"
    eco_log="$(mktemp)"
    if npx skills add "$skill" -g -y >"$eco_log" 2>&1; then
      # What just landed is content from a personal repo, and it loads as INSTRUCTIONS
      # in every future session. Read it before trusting it: DANGEROUS quarantines the
      # skill instead of activating it. The manifest already records one upstream repo
      # silently deleting skills — the supply chain is real, so the scan is not optional.
      if [ -d "$SKILLS_DIR/$skill_name" ]; then
        if node scripts/check-skill-security.js --dir "$SKILLS_DIR/$skill_name" >"$eco_log" 2>&1; then
          ok "Ecosystem skill: $skill_name (scanned)"
          rm -f "$eco_log"
        else
          mkdir -p "$SKILLS_DIR/.quarantine"
          rm -rf "$SKILLS_DIR/.quarantine/$skill_name"
          mv "$SKILLS_DIR/$skill_name" "$SKILLS_DIR/.quarantine/$skill_name"
          warn "QUARANTINED: $skill_name — the security scan flagged it DANGEROUS"
          info "Findings: $eco_log · content moved to $SKILLS_DIR/.quarantine/$skill_name"
          info "Read the findings before deciding anything; do not move it back unread."
        fi
      else
        # `npx skills add` sometimes installs under a name that differs from the
        # source slug (the manifest documents the 'Stripe Payments' case). A skill
        # we cannot locate is a skill we did not scan — say so, never imply it.
        ok "Ecosystem skill: $skill_name"
        warn "  installed under a different directory name — NOT scanned. Scan manually:"
        info "  node scripts/check-skill-security.js --dir ~/.claude/skills/<actual-name>"
        rm -f "$eco_log"
      fi
    else
      warn "Could not install $skill_name — skipping (run manually: npx skills add $skill -g -y)"
      info "Details: $eco_log"
    fi
  done < <(node -e '
    const m = require("./skills-manifest.json").base;
    for (const [k, v] of Object.entries(m)) {
      if (k.startsWith("_")) continue;
      console.log(v.source);
    }
  ' 2>/dev/null)
else
  warn "npx not found — skipping ecosystem skills"
  info "Install Node.js 18+ then re-run install.sh"
fi

info "Conditional skills (n8n, Odoo, FastAPI, Go, Stripe, DevOps, legacy) are NOT"
info "installed now — Phase 0 installs them once Phase 4 defines the stack."

# ── 3. Plugin template (for ss-new to find the template) ────────────────────
echo ""
echo "Copying template to plugin directory..."
# The template is ASSEMBLED by cli/scripts/copy-template.js — agents and hooks
# folded into .claude/, repo-root checkers bundled in — and this step only copies
# that output.
#
# It used to assemble its own version, and the two had already diverged: this one
# shipped template/state.json (which `sisaas init` never reads — it writes its
# own) and dropped .github, .gitattributes and check-mcp-contract.js. .github
# carries the CI gates, the only enforcement that survives once the plugin and
# the CLI are gone. One assembler, two consumers.
BUNDLE="$SCRIPT_DIR/cli/template"
if [ ! -d "$BUNDLE" ] && command -v node &>/dev/null; then
  node "$SCRIPT_DIR/cli/scripts/copy-template.js" >/dev/null 2>&1 || true
fi

if [ -d "$BUNDLE" ]; then
  mkdir -p "$PLUGIN_DIR"
  rm -rf "$PLUGIN_DIR/template"
  cp -r "$BUNDLE" "$PLUGIN_DIR/template"
  echo "$PLUGIN_DIR/template" > "$PLUGIN_DIR/.template_path"
  ok "Template installed at $PLUGIN_DIR/template/"
else
  warn "Template bundle not found — run 'cd cli && npm run build' then re-run install.sh"
fi

# ── 4. CLI (optional) ────────────────────────────────────────────────────────
if [[ "$1" == "--cli" || "$1" == "--all" ]]; then
  echo ""
  echo "Building and installing CLI..."
  if command -v node &>/dev/null && command -v npm &>/dev/null; then
    cd "$SCRIPT_DIR/cli"
    npm install --silent
    npm run build
    npm link
    ok "CLI installed globally: sisaas"
    info "Run: sisaas --version"
  else
    warn "Node.js not found — skipping CLI install"
    info "Install Node.js 18+ and run: cd cli && npm install && npm run build && npm link"
  fi
fi

# ── Summary ─────────────────────────────────────────────────────────────────
echo ""
echo "────────────────────────────────────────"
echo -e "${GREEN}✅ SiSaaS plugin installed${NC}"
echo ""
echo "Available skills in Claude Code:"
echo ""

# Derived from what was just installed, not from a list kept here. The list this
# replaced advertised nine of the fourteen skills, under their un-namespaced
# names, three lines below the line saying they load namespaced — and one entry
# had leaked out of its own quotes into the previous echo.
if command -v node &>/dev/null; then
  node -e '
    const fs = require("fs"), path = require("path")
    const dir = process.argv[1]
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory())) {
      const f = path.join(dir, d.name, "SKILL.md")
      if (!fs.existsSync(f)) continue
      const m = fs.readFileSync(f, "utf-8").match(/^description:\s*>?\s*\n?([\s\S]*?)(?=\n[a-z_]+:|\n---)/m)
      let desc = m ? m[1].replace(/\s+/g, " ").trim() : ""
      desc = desc.split(/(?<=\.)\s/)[0]
      if (desc.length > 66) desc = desc.slice(0, 63).trimEnd() + "…"
      console.log("  /" + d.name.padEnd(20) + " " + desc)
    }
  ' "$SKILLS_DIR/sisaas/skills" 2>/dev/null || ls "$SKILLS_DIR/sisaas/skills" | sed 's|^|  /|'
  echo ""
  info "They also load namespaced: /sisaas:ss-run, /sisaas:ss-new, …"
else
  ls "$SKILLS_DIR/sisaas/skills" | sed 's|^|  /|'
fi
echo ""
echo "Or use the CLI (if installed):"
echo "  sisaas init <project-name>"
echo "  sisaas status"
echo ""
echo "Restart Claude Code to activate the new skills."
echo ""
