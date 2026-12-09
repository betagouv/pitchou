#!/usr/bin/env bash
set -eo pipefail

# Pauses jobs that sync or send data. Purge jobs (sessions, events) never go through this switch.

if [ "${DISABLE_SCHEDULED_TASKS:-false}" = "true" ]; then
  echo "Scheduled tasks disabled for this application"
  exit 0
fi

exec "$@"
