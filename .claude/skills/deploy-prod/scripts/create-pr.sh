#!/usr/bin/env bash
set -euo pipefail

gh pr create \
  --base prod \
  --head master \
  --assignee @me \
  --title "Deploy $(date +%F)" \
  --body-file -
