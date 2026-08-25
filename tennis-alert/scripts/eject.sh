#!/usr/bin/env bash
# Détache ce dossier dans son propre dépôt Git, sans l'historique du dépôt
# d'origine. Usage : ./scripts/eject.sh ~/projets/tennis-alert
set -euo pipefail

destination="${1:-}"
if [ -z "$destination" ]; then
  echo "Usage : $0 <dossier-de-destination>" >&2
  exit 1
fi
if [ -e "$destination" ]; then
  echo "« $destination » existe déjà." >&2
  exit 1
fi

source_dir="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$destination"

# On copie tout sauf ce qui est local à la machine.
(cd "$source_dir" && tar --exclude='./.git' --exclude='./node_modules' \
  --exclude='./.env' --exclude='./.state.json' -cf - .) | (cd "$destination" && tar -xf -)

cd "$destination"
git init -q -b main 2>/dev/null || { git init -q; git checkout -q -b main; }
git add -A
git commit -qm "Système d'alerte tennis : premier commit"

echo "Dépôt créé dans $destination"
echo
echo "Étapes suivantes :"
echo "  cd $destination"
echo "  cp .env.example .env   # puis remplis le token et la clé API"
echo "  npm run demo           # vérifie que tout fonctionne"
echo "  git remote add origin git@github.com:<toi>/tennis-alert.git"
echo "  git push -u origin main"
