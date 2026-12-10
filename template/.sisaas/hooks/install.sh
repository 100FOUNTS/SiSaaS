#!/bin/bash
# Install SiSaaS git hooks into .git/hooks/

HOOKS_DIR=$(git rev-parse --git-path hooks 2>/dev/null)
SOURCE_DIR=$(cd "$(dirname "$0")" && pwd)

if [ -z "$HOOKS_DIR" ]; then
  echo "❌ Not a git repository. Run 'git init' first."
  exit 1
fi

mkdir -p "$HOOKS_DIR"

echo "→ Installing SiSaaS git hooks..."

cp "$SOURCE_DIR/pre-commit" "$HOOKS_DIR/pre-commit"
chmod +x "$HOOKS_DIR/pre-commit"

echo "✅ pre-commit hook installed"
echo ""
echo "The hook enforces gate approval before committing to main/production/release branches."
