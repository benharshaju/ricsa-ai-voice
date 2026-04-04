#!/usr/bin/env python3
"""Deploy RICSA AI to Hostinger VPS - using pre-built image with runtime setup"""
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

# Use python:3.11-slim as base image (no build needed)
# The url parameter clones the GitHub repo to the project directory
# The entrypoint installs dependencies and starts the server
COMPOSE_CONTENT = """services:
  ricsa-ai:
    image: python:3.11-slim
    restart: unless-stopped
    working_dir: /app
    volumes:
      - ./:/app
    command: >
      bash -c "pip install --no-cache-dir fastapi uvicorn openai websockets edge-tts aiofiles 2>/dev/null &&
      python3 backend/server.py"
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

    # Wait for any pending delete
    time.sleep(15)

    print("Creating ricsa-ai project with python:3.11-slim image...")
    payload = {
        "project_name": "ricsa-ai",
        "content": COMPOSE_CONTENT,
        "url": "https://github.com/benharshaju/ricsa-ai-voice",
        "environment": env
    }

    resp = requests.post(f"{BASE_URL}/{VPS_ID}/docker", headers=HEADERS, json=payload)
    print(f"Response: {resp.status_code} - {resp.text}")

    if resp.status_code in (200, 201, 202):
        data = resp.json()
        action_id = data.get("id")
        if action_id:
            print(f"\nWaiting for deployment (action {action_id})...")
            result = wait_for_action(action_id, timeout=180)
            print(f"Final state: {result.get('state')}")
            
            # Wait for pip install + server startup
            print("\nWaiting 30s for pip install and server startup...")
            time.sleep(30)
            
            # Check health
            try:
                health = requests.get("https://ricsa-ai.srv1473479.hstgr.cloud/api/health", timeout=15)
                print(f"Health check: {health.status_code} - {health.text}")
            except Exception as e:
                print(f"Health check failed: {e}")
            
            # Check TTS voices
            try:
                voices = requests.get("https://ricsa-ai.srv1473479.hstgr.cloud/api/tts/voices", timeout=15)
                print(f"TTS voices: {voices.status_code} - {voices.text}")
            except Exception as e:
                print(f"TTS check failed: {e}")

if __name__ == "__main__":
    main()
