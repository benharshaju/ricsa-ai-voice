# RICSA AI Voice Receptionist

**AI-Powered Voice Receptionist for Riffa Cars Showroom, Bahrain**

A web-based voice call platform where customers can speak with RICSA AI, a professional AI sales executive, directly from their browser. No Twilio or third-party telephony required.

---

## Live Application

**Main Platform:** [https://8000-ir0ph9x61g2xu2muguvyx-3d9d0242.sg1.manus.computer](https://8000-ir0ph9x61g2xu2muguvyx-3d9d0242.sg1.manus.computer)

**Embed Demo:** [https://8000-ir0ph9x61g2xu2muguvyx-3d9d0242.sg1.manus.computer/embed-demo](https://8000-ir0ph9x61g2xu2muguvyx-3d9d0242.sg1.manus.computer/embed-demo)

---

## Features

| Feature | Description |
|---|---|
| **Voice Calls** | Browser-based voice calls using Web Speech API for STT and SpeechSynthesis for TTS |
| **AI Responses** | Powered by OpenAI-compatible API (gemini-2.5-flash) with RICSA AI personality |
| **Bilingual** | Full support for English and Malayalam |
| **Real-time WebSocket** | Low-latency communication between browser and server |
| **Call History** | Logs all calls with full transcripts, viewable in the sidebar |
| **Audio Visualization** | Live waveform visualizer during calls |
| **Embeddable Widget** | Single-line script tag to add RICSA AI to any website |
| **Modern UI** | Dark premium automotive theme with Riffa Cars branding |
| **Keyboard Shortcuts** | Space to start/end call, M to mute, Esc to close modals |

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│                    Browser                       │
│  ┌──────────┐  ┌──────────┐  ┌───────────────┐ │
│  │ Web Speech│  │ Speech   │  │ Audio Context  │ │
│  │ API (STT) │  │ Synthesis│  │ (Waveform)    │ │
│  └─────┬─────┘  └────▲─────┘  └───────────────┘ │
│        │              │                           │
│        ▼              │                           │
│  ┌─────────────────────────────────────────────┐ │
│  │           WebSocket Connection               │ │
│  └──────────────────┬──────────────────────────┘ │
└─────────────────────┼───────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────┐
│              FastAPI Backend (Python)             │
│  ┌──────────────┐  ┌─────────────────────────┐  │
│  │ WebSocket    │  │ REST API                │  │
│  │ Handler      │  │ /api/chat               │  │
│  │ /ws/voice/   │  │ /api/call-logs          │  │
│  └──────┬───────┘  └─────────────────────────┘  │
│         │                                        │
│         ▼                                        │
│  ┌──────────────────────────────────────────┐   │
│  │     OpenAI-Compatible API                 │   │
│  │     Model: gemini-2.5-flash               │   │
│  │     System Prompt: RICSA AI Personality    │   │
│  └──────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

---

## Project Structure

```
ricsa_voice_platform/
├── backend/
│   └── server.py          # FastAPI backend with WebSocket & AI integration
├── frontend/
│   ├── index.html          # Main platform UI
│   ├── embed-demo.html     # Widget embed demonstration page
│   ├── widget.html         # Standalone widget page
│   ├── widget.js           # Embeddable widget script
│   ├── css/
│   │   └── styles.css      # Premium automotive UI styles
│   └── js/
│       └── app.js          # Main application logic (STT, TTS, WebSocket)
├── server.log              # Server runtime logs
└── README.md               # This file
```

---

## Tech Stack

| Component | Technology |
|---|---|
| **Backend** | Python 3.11 + FastAPI + Uvicorn |
| **AI Model** | gemini-2.5-flash via OpenAI-compatible API |
| **Real-time** | WebSocket (native browser + FastAPI) |
| **Speech-to-Text** | Web Speech API (browser-native) |
| **Text-to-Speech** | SpeechSynthesis API (browser-native) |
| **Frontend** | Vanilla HTML/CSS/JS (no framework dependency) |
| **Audio Viz** | Web Audio API + Canvas |

---

## How to Run

### Prerequisites

- Python 3.11+
- `OPENAI_API_KEY` environment variable set

### Install Dependencies

```bash
pip install openai fastapi uvicorn websockets python-multipart aiofiles
```

### Start the Server

```bash
cd ricsa_voice_platform/backend
python3 server.py
```

The application will be available at `http://localhost:8000`.

---

## Embedding the Widget

Add this single line to any HTML page to embed the RICSA AI voice receptionist:

```html
<script src="https://YOUR_DOMAIN/widget.js"></script>
```

This adds a floating phone button to the bottom-right corner. Customers can click it to open the voice call panel and speak with RICSA AI.

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/chat` | Text-based chat (fallback) |
| GET | `/api/call-logs` | Retrieve all call logs |
| DELETE | `/api/call-logs` | Clear call history |
| WS | `/ws/voice/{session_id}` | Real-time voice chat WebSocket |

---

## RICSA AI Personality

RICSA AI acts as a professional sales executive for Riffa Cars Showroom with knowledge of both showroom locations (Manama and Muharraq branches), all available car brands, services offered, and contact information. The AI asks about customer preferences, recommends suitable vehicles, handles objections, and guides customers to visit the showroom or connect via WhatsApp.

---

**Built for Riffa Cars Showroom W.L.L, Bahrain**
