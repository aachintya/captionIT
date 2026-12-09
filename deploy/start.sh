#!/bin/sh
# Runs the API and the worker side by side. If either one stops, stop the other too and exit,
# so the host restarts the whole container instead of leaving half the app running.
set -u
cd /app/server

# Node with the tsx loader directly: no npx or tsx launcher processes, which cost ~350 MB.
node --import tsx src/api.ts &
api=$!
node --import tsx src/worker.ts &
worker=$!

trap 'kill $api $worker 2>/dev/null' INT TERM

# Wait until either process exits.
while kill -0 $api 2>/dev/null && kill -0 $worker 2>/dev/null; do sleep 2; done
echo "a process stopped; shutting down"
kill $api $worker 2>/dev/null
wait
exit 1
