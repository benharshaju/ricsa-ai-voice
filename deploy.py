#!/usr/bin/env python3
"""Deploy RICSA AI to Hostinger VPS via Docker Manager API"""
import json
import os
import requests
import sys
import time

API_KEY = os.environ.get("HOSTINGER_API_KEY") or sys.exit("Error: HOSTINGER_API_KEY environment variable is not set")
VPS_ID = os.environ.get("HOSTINGER_VPS_ID") or sys.exit("Error: HOSTINGER_VPS_ID environment variable is not set")
BASE_URL = "https://developers.hostinger.com/api/vps/v1/virtual-machines"
HEADERS = {
    "Authorization": f"Bearer {API_KEY}",
    "Content-Type": "application/json"
}

COMPOSE_CONTENT = """services:
  ricsa-ai:
    build: .
    restart: unless-stopped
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

def wait_for_action(action_id, timeout=120):
    """Wait for an action to complete"""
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
    
    # Step 1: Create the project
    print("Creating ricsa-ai project...")
    payload = {
        "project_name": "ricsa-ai",
        "content": COMPOSE_CONTENT,
        "url": "https://github.com/benharshaju/ricsa-ai-voice",
        "environment": env
    }
    
    print(f"Payload keys: {list(payload.keys())}")
    print(f"Content length: {len(payload['content'])}")
    
    resp = requests.post(
        f"{BASE_URL}/{VPS_ID}/docker",
        headers=HEADERS,
        json=payload
    )
    
    print(f"Response: {resp.status_code}")
    print(f"Body: {resp.text}")
    
    if resp.status_code in (200, 201, 202):
        data = resp.json()
        action_id = data.get("id")
        if action_id:
            print(f"\nWaiting for deployment (action {action_id})...")
            result = wait_for_action(action_id)
            print(f"Final state: {result.get('state')}")
    else:
        print(f"Failed: {resp.text}")

if __name__ == "__main__":
    main()
