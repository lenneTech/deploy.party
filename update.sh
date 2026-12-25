#!/bin/bash

# Exit in case of error
set -e

# .env and docker-compose.yml sit next to this script, whatever directory it is called from
cd "$(dirname "$0")"

echo "Load .env file"
# Load local .env
if [ -f .env ]; then
    # Load Environment Variables
    export $(cat .env | grep -v '#' | awk '/=/ {print $1}')
fi

# DEV-4027: bind an older registry, published on all interfaces, to 127.0.0.1. The script keeps the
# data volume, refuses during a push and rolls back by itself if anything differs afterwards.
if [ -f ./secure-registry.sh ]; then
    bash ./secure-registry.sh || echo "Registry not switched to 127.0.0.1, see the output above. The update continues."
fi

docker stack rm deploy-party
sleep 10
docker pull ghcr.io/lennetech/deploy.party/app:latest
docker pull ghcr.io/lennetech/deploy.party/api:latest
docker stack deploy -c docker-compose.yml deploy-party

echo "--------------------------------------------------------------------------------"
echo "Waiting for deploy.party to start..."

sleep 10

TIMEOUT=180
START_TIME=$(date +%s)
BAR_LENGTH=50

while true; do
    CONTAINER_ID=$(docker ps --filter "ancestor=ghcr.io/lennetech/deploy.party/app:latest" --format "{{.ID}}")
    # No container yet counts as not ready, so the loop goes on until TIMEOUT
    STATUS=$(docker inspect --format='{{.State.Health.Status}}' "$CONTAINER_ID" 2>/dev/null || true)

    if [ "$STATUS" = "healthy" ]; then
        PROGRESS=100
        FILLED=$((PROGRESS * BAR_LENGTH / 100))
        EMPTY=$((BAR_LENGTH - FILLED))
        BAR=$(printf "%0.s#" $(seq 1 $FILLED))
        SPACES=$(printf "%0.s " $(seq 1 $EMPTY))
        printf "\r[%s%s] %d%%" "$BAR" "$SPACES" "$PROGRESS"
        sleep 10
        echo "\nSuccessfully updated deploy.party!"
        exit 0
    fi

    CURRENT_TIME=$(date +%s)
    ELAPSED_TIME=$((CURRENT_TIME - START_TIME))
    if [ $ELAPSED_TIME -ge $TIMEOUT ]; then
        echo "\nThe container did not reach the 'healthy' status within the timeout period."
        exit 1
    fi

    PROGRESS=$((ELAPSED_TIME * 100 / TIMEOUT))
    FILLED=$((PROGRESS * BAR_LENGTH / 100))
    EMPTY=$((BAR_LENGTH - FILLED))
    BAR=$(printf "%0.s#" $(seq 1 $FILLED))
    SPACES=$(printf "%0.s " $(seq 1 $EMPTY))
    printf "\r[%s%s] %d%%" "$BAR" "$SPACES" "$PROGRESS"

    sleep 2
done