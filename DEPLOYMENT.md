# RICSA AI Voice Receptionist — Hostinger VPS Deployment

## Production URLs

| Endpoint | URL |
|---|---|
| **Main Platform (HTTPS)** | https://ricsa-ai.srv1473479.hstgr.cloud |
| **Embed Demo** | https://ricsa-ai.srv1473479.hstgr.cloud/embed-demo |
| **Widget JS** | https://ricsa-ai.srv1473479.hstgr.cloud/widget.js |
| **Health Check** | https://ricsa-ai.srv1473479.hstgr.cloud/api/health |
| **Direct IP Access** | http://187.77.146.68:32769 |

## Architecture

The platform is deployed as a Docker container on the Hostinger VPS (KVM 1) with the following stack:

- **VPS**: Hostinger KVM 1 (1 CPU, 4GB RAM, 50GB Disk) — Ubuntu 24.04
- **Reverse Proxy**: Traefik (pre-installed) handles SSL termination via Let's Encrypt and routes traffic to the container
- **Container**: Python 3.11-slim running FastAPI + Uvicorn on port 8000
- **SSL**: Automatic HTTPS via Traefik's Let's Encrypt ACME resolver
- **WebSocket**: Fully supported through Traefik's HTTP/2 proxy

## Deployment Method

The deployment was performed entirely via the **Hostinger Docker Manager API** — no SSH access was required. The API cloned the GitHub repository, built the Docker image from the Dockerfile, and started the container with `docker-compose up`.

### API Call Used

```
POST https://developers.hostinger.com/api/vps/v1/virtual-machines/1473479/docker
Authorization: Bearer <HOSTINGER_API_KEY>
Content-Type: application/json

{
  "project_name": "ricsa-ai",
  "content": "https://github.com/benharshaju/ricsa-ai-voice",
  "environment": "OPENAI_API_KEY=<key>\nOPENAI_BASE_URL=<url>\nTRAEFIK_HOST=srv1473479.hstgr.cloud"
}
```

## GitHub Repository

**URL**: https://github.com/benharshaju/ricsa-ai-voice

The repository contains the complete source code including the Dockerfile and docker-compose.yaml. The Hostinger API resolves the GitHub URL to the `docker-compose.yaml` in the master branch automatically.

## Docker Configuration

### Dockerfile

The Dockerfile uses `python:3.11-slim` as the base image, installs FastAPI, Uvicorn, OpenAI, and websockets, then copies the backend and frontend code into the container. The server runs on port 8000.

### docker-compose.yaml

The compose file defines a single service (`ricsa-ai`) with Traefik labels for automatic routing. The service is configured with:

- Traefik HTTP and HTTPS routers pointing to `ricsa-ai.srv1473479.hstgr.cloud`
- Let's Encrypt TLS certificate resolver
- Load balancer targeting container port 8000
- Environment variables for `OPENAI_API_KEY` and `OPENAI_BASE_URL`

## Updating the Deployment

To update the deployed application after code changes:

1. Push changes to the `master` branch of the GitHub repository
2. Call the Hostinger Docker Manager API to update the project:

```bash
curl -X POST "https://developers.hostinger.com/api/vps/v1/virtual-machines/1473479/docker/ricsa-ai/update" \
  -H "Authorization: Bearer <HOSTINGER_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"content": "https://github.com/benharshaju/ricsa-ai-voice"}'
```

## Embed Widget

To add the RICSA AI voice receptionist to any website, include this single script tag:

```html
<script src="https://ricsa-ai.srv1473479.hstgr.cloud/widget.js"></script>
```

This adds a floating phone button to the bottom-right corner. Customers can click it to start a voice conversation with RICSA AI.

## Verification Results

All endpoints have been tested and confirmed working:

| Test | Result |
|---|---|
| HTTPS Health Check | 200 OK |
| Chat API (English) | Working — returns AI responses |
| Chat API (Malayalam) | Working — returns Malayalam responses |
| WebSocket Connection | Connected successfully via WSS |
| Frontend Serving | All HTML, CSS, JS files served correctly |
| SSL Certificate | Valid Let's Encrypt certificate |
| Traefik Routing | Properly routing to container |

## Coexisting Services

The VPS also runs the following Docker projects alongside RICSA AI:

| Project | Status |
|---|---|
| traefik | Running (reverse proxy) |
| n8n-alfh | Running (workflow automation) |
| openclaw-cgac | Running |
| **ricsa-ai** | **Running** |
