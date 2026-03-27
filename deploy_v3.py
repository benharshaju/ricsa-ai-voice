#!/usr/bin/env python3
"""Deploy RICSA AI to Hostinger VPS - clone repo at runtime inside container"""
import json
import os
import sys
import requests
import time

API_KEY = os.environ.get("HOSTINGER_API_KEY") or sys.exit("Error: HOSTINGER_API_KEY environment variable is not set")
VPS_ID = os.environ.get("HOSTINGER_VPS_ID") or sys.exit("Error: HOSTINGER_VPS_ID environment variable is not set")
BASE_URL = "https://developers.hostinger.com/api/vps/v1/virtual-machines"
HEADERS = {
    "Authorization": f"Bearer {API_KEY}",
    "Content-Type": "application/json"
}

# Clone the repo inside the container at startup, install deps, and run
COMPOSE_CONTENT = """services:
  ricsa-ai:
    image: python:3.11-slim
    restart: unless-stopped
    working_dir: /app
    command: >
      bash -c "
        apt-get update -qq && apt-get install -y -qq git > /dev/null 2>&1 &&
        if [ ! -f /app/backend/server.py ]; then
          git clone https://github.com/benharshaju/ricsa-ai-voice.git /tmp/repo &&
          cp -r /tmp/repo/* /app/ &&
          rm -rf /tmp/repo;
        fi &&
        pip install --no-cache-dir fastapi uvicorn openai websockets edge-tts aiofiles slowapi > /dev/null 2>&1 &&
        python3 backend/server.py
      "
    volumes:
      - ricsa-data:/app
    ports:
      - "8000"
    labels:
      - traefik.enable=true
      - traefik.http.routers.${COMPOSE_PROJECT_NAME}.rule=Host(`${COMPOSE_PROJECT_NAME}.${TRAEFIK_HOST}`)
      - traefik.http.routers.${COMPOSE_PROJECT_NAME}.entrypoints=websecure
      - traefik.http.routers.${COMPOSE_PROJECT_NAME}.tls.certresolver=letsencrypt
      - traefik.http.services.${COMPOSE_PROJECT_NAME}.loadbalancer.server.port=8000
      - traefik.http.routers.${COMPOSE_PROJECT_NAME}-http.rule=Host(`${COMPOSE_PROJECT_NAME}.${TRAEFIK_HOST}`)
      - traefik.http.routers.${COMPOSE_PROJECT_NAME}-http.entrypoints=web
    environment:
      - OPENAI_API_KEY=${OPENAI_API_KEY}
      - OPENAI_BASE_URL=${OPENAI_BASE_URL}

volumes:
  ricsa-data:
"""

def wait_for_action(action_id, timeout=180):
    url = f"{BASE_URL}/{VPS_ID}/actions/{action_id}"
    start = time.time()
    while time.time() - start < timeout:
        resp = requests.get(url, headers=HEADERS)
        data = resp.json()
        state = data.get("state", "unknown")
        print(f"  Action {action_id}: {state}")
        if state in ("success", "error", "failed"):
            return data
        time.sleep(5)
    return {"state": "timeout"}

def main():
    openai_key = os.environ.get("OPENAI_API_KEY", "")
    openai_url = os.environ.get("OPENAI_BASE_URL", "")
    env = f"OPENAI_API_KEY={openai_key}\nOPENAI_BASE_URL={openai_url}\nTRAEFIK_HOST=srv1473479.hstgr.cloud\n"

    # Wait for delete to complete
    print("Waiting 20s for previous delete to complete...")
    time.sleep(20)

    print("Creating ricsa-ai project...")
    payload = {
        "project_name": "ricsa-ai",
        "content": COMPOSE_CONTENT,
        "environment": env
    }

    resp = requests.post(f"{BASE_URL}/{VPS_ID}/docker", headers=HEADERS, json=payload)
    print(f"Response: {resp.status_code} - {resp.text[:200]}")

    if resp.status_code in (200, 201, 202):
        data = resp.json()
        action_id = data.get("id")
        if action_id:
            print(f"\nWaiting for deployment (action {action_id})...")
            result = wait_for_action(action_id, timeout=180)
            print(f"Final state: {result.get('state')}")
            
            # Wait for git clone + pip install + server startup (takes ~60-90s)
            print("\nWaiting 90s for git clone, pip install, and server startup...")
            time.sleep(90)
            
            # Check health
            for attempt in range(3):
                try:
                    health = requests.get("https://ricsa-ai.srv1473479.hstgr.cloud/api/health", timeout=15)
                    print(f"Health check (attempt {attempt+1}): {health.status_code} - {health.text[:200]}")
                    if health.status_code == 200:
                        break
                except Exception as e:
                    print(f"Health check (attempt {attempt+1}) failed: {e}")
                time.sleep(15)
            
            # Check TTS voices
            try:
                voices = requests.get("https://ricsa-ai.srv1473479.hstgr.cloud/api/tts/voices", timeout=15)
                print(f"TTS voices: {voices.status_code} - {voices.text[:200]}")
            except Exception as e:
                print(f"TTS check failed: {e}")

if __name__ == "__main__":
    main()
