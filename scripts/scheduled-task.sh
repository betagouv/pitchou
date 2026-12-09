#!/usr/bin/env bash
set -eo pipefail

if [ "${DISABLE_SCHEDULED_TASKS:-false}" = "true" ]; then
  echo "Scheduled tasks disabled for this application"
  exit 0
fi

exec "$@"
