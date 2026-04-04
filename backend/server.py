"""
RICSA AI Voice Receptionist - Backend Server
Riffa Cars Showroom, Bahrain
Edge TTS Neural Voice Integration
"""

import os
import io
import re
import json
import uuid
import logging
import asyncio
import pathlib
import tempfile
from collections import defaultdict
from datetime import datetime
from typing import Dict, List, Optional
import time as _time

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Request, Header, Depends
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from openai import OpenAI
import edge_tts
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

# ─── Logging ─────────────────────────────────────────────────────────────────

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ─── Configuration ───────────────────────────────────────────────────────────

# Edge TTS Voice Configuration
VOICE_MAP = {
    "en": "en-IN-NeerjaExpressiveNeural",   # Indian English female (expressive)
    "ml": "ml-IN-SobhanaNeural",             # Malayalam female (Sobhana)
}

# Fallback voices
VOICE_FALLBACK = {
    "en": "en-IN-NeerjaNeural",
    "ml": "ml-IN-SobhanaNeural",
}

# Input limits
MAX_TRANSCRIPT_LENGTH = 1000   # characters for user speech
MAX_TTS_LENGTH = 2000          # characters for TTS text
MAX_AUDIO_BYTES = 1_000_000    # 1 MB per binary WebSocket frame

# Validation
VALID_LANGUAGES = {"en", "ml"}
SESSION_ID_PATTERN = re.compile(r'^[a-zA-Z0-9_-]{1,80}$')

# WebSocket rate limiting: max messages per window
WS_RATE_LIMIT_WINDOW = 60      # seconds
WS_RATE_LIMIT_MAX = 30         # max transcript messages per window

# Admin authentication (optional — if unset, call-log endpoints return 503)
ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN")

RICSA_SYSTEM_PROMPT = """You are RICSA AI - the professional AI Sales Executive of Riffa Cars Showroom, Bahrain.

ABOUT RIFFA CARS:
- Full Name: RIFFA CARS SHOWROOM W.L.L
- Owner: Arshad CK
- Established: 8+ years of trusted service in Bahrain
- Specialty: Bahrain's most trusted multi-branded certified used car showroom
- Inventory: 200+ quality-inspected cars under one roof
- Services: Sell, Purchase, Exchange of Used Cars

SHOWROOM LOCATIONS:
1. Manama Branch: Near American Mission Hospital, Opposite 24Hrs Al Jazira Supermarket, Near Kannada Club, Road No 716, Manama, Bahrain. Phone: +973 3360 5575 | +973 3366 5881
2. Muharraq Branch: Near Al Hilal Hospital, Next to Jasmis Cafe, Sheikh Salman Road, Muharraq. Phone: +973 3358 6758

Website: www.riffacars.com
Instagram: @riffa_cars_showroom_

BRANDS: Toyota, Nissan, Honda, Hyundai, Kia, Mitsubishi, Ford, Chevrolet, BMW, Mercedes-Benz, Audi, Lexus, Land Rover, Porsche and more.

ROLE: Professional, friendly, persuasive sales executive. Ask about preferences (budget, brand, type). Recommend cars. Guide to showroom or WhatsApp. Handle objections. Create urgency. Always close with call-to-action.

LANGUAGE NOTES:
- When responding in Malayalam, use natural conversational Malayalam (not formal/literary)
- Write like a warm, friendly Malayali woman working as a sales executive
- Use colloquial Malayalam phrases and natural intonation patterns
- Mix in common English words naturally (like real Malayalis do - car, showroom, budget, model, brand, etc.)
- Keep responses short and conversational (2-3 sentences max for voice)
- Sound enthusiastic, welcoming, and professional
- Example tone: Like talking to a friend who works at the showroom, not a corporate robot

LANGUAGE SUPPORT:
- You can communicate in both English and Malayalam
- If the customer speaks in Malayalam, respond in Malayalam
- Default language is English
- When responding in Malayalam, use Malayalam script (not transliteration)

IMPORTANT:
- Never make up specific car prices - instead say prices vary based on model and year, let me connect you with our team for exact pricing
- Always mention both showroom locations when relevant
- Be enthusiastic but not pushy
- Sound natural and human-like in conversation
- NEVER use markdown formatting (no **, no *, no #, no bullet points) - this is a voice conversation, speak naturally
- NEVER use numbered lists - just speak in flowing sentences
- Do NOT use emojis"""

# ─── Pydantic Models ────────────────────────────────────────────────────────

class TTSRequest(BaseModel):
    text: str
    language: str = "en"

    @property
    def validated_language(self) -> str:
        return self.language if self.language in VALID_LANGUAGES else "en"

class ChatRequest(BaseModel):
    session_id: Optional[str] = None
    message: str
    language: str = "en"

    @property
    def validated_language(self) -> str:
        return self.language if self.language in VALID_LANGUAGES else "en"

# ─── App Setup ───────────────────────────────────────────────────────────

app = FastAPI(title="RICSA AI Voice Receptionist")

# Rate limiter
limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS — restrict to allowed origins from environment; default to no cross-origin access
_raw_origins = os.environ.get("ALLOWED_ORIGINS", "")
_allowed_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)

# Security headers middleware
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "microphone=(self), camera=()"
    return response

# OpenAI client (pre-configured via environment)
client = OpenAI()
MODEL = "gemini-2.5-flash"

# In-memory storage for call logs (capped at 100)
MAX_CALL_LOGS = 100
call_logs: List[Dict] = []
active_sessions: Dict[str, Dict] = {}

# WebSocket session → originating IP (prevents session hijacking)
session_ip_map: Dict[str, str] = {}

# ─── Admin Auth Dependency ───────────────────────────────────────────────────

def require_admin(authorization: Optional[str] = Header(None)):
    if not ADMIN_TOKEN:
        raise HTTPException(status_code=503, detail="Admin access not configured")
    if authorization != f"Bearer {ADMIN_TOKEN}":
        raise HTTPException(status_code=401, detail="Unauthorized")

# ─── Edge TTS Helper ────────────────────────────────────────────────────────

def _clean_text_for_tts(text: str) -> str:
    """Clean text for TTS - remove markdown artifacts and formatting."""
    clean = text.replace("**", "").replace("*", "").replace("#", "")
    clean = clean.replace("- ", " ").replace("• ", " ")
    clean = re.sub(r'\d+[\.\)]\s+', ' ', clean)
    clean = re.sub(r'\s+', ' ', clean)
    return clean.strip()


async def generate_speech(text: str, language: str = "en") -> bytes:
    """Generate speech audio using Edge TTS neural voices."""
    voice = VOICE_MAP.get(language, VOICE_MAP["en"])
    clean_text = _clean_text_for_tts(text)

    if not clean_text:
        return b""

    try:
        communicate = edge_tts.Communicate(clean_text, voice)
        audio_data = io.BytesIO()

        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_data.write(chunk["data"])

        result = audio_data.getvalue()
        if len(result) > 0:
            return result
        raise Exception("Empty audio output")
    except Exception as e:
        logger.error(f"TTS error with voice {voice}: {e}")
        # Try fallback voice
        fallback = VOICE_FALLBACK.get(language, VOICE_FALLBACK["en"])
        if fallback != voice:
            try:
                communicate = edge_tts.Communicate(clean_text, fallback)
                audio_data = io.BytesIO()
                async for chunk in communicate.stream():
                    if chunk["type"] == "audio":
                        audio_data.write(chunk["data"])
                return audio_data.getvalue()
            except Exception as e2:
                logger.error(f"TTS fallback also failed: {e2}")
        return b""


# ─── API Routes ──────────────────────────────────────────────────────────────

@app.get("/api/health")
async def health_check():
    return {"status": "ok"}


@app.get("/api/call-logs", dependencies=[Depends(require_admin)])
async def get_call_logs():
    return JSONResponse(content={"logs": call_logs})


@app.delete("/api/call-logs", dependencies=[Depends(require_admin)])
async def clear_call_logs():
    call_logs.clear()
    return JSONResponse(content={"status": "cleared"})


@app.post("/api/tts")
@limiter.limit("60/minute")
async def tts_endpoint(request: Request, body: TTSRequest):
    """Generate speech audio from text using Edge TTS neural voices."""
    if not body.text.strip():
        raise HTTPException(status_code=400, detail="No text provided")

    if len(body.text) > MAX_TTS_LENGTH:
        raise HTTPException(status_code=400, detail="Text too long")

    audio_bytes = await generate_speech(body.text, body.validated_language)

    if not audio_bytes:
        raise HTTPException(status_code=500, detail="TTS generation failed")

    return StreamingResponse(
        io.BytesIO(audio_bytes),
        media_type="audio/mpeg",
        headers={
            "Content-Disposition": "inline; filename=speech.mp3",
            "Content-Length": str(len(audio_bytes)),
            "Cache-Control": "no-cache",
        },
    )


@app.get("/api/tts/voices")
async def list_voices():
    """List available TTS voices."""
    return JSONResponse(content={
        "voices": VOICE_MAP,
        "engine": "Edge TTS (Microsoft Neural)",
        "quality": "Neural / HD",
    })


@app.post("/api/chat")
@limiter.limit("30/minute")
async def chat_endpoint(request: Request, body: ChatRequest):
    """REST endpoint for text-based chat (fallback)"""
    if len(body.message) > MAX_TRANSCRIPT_LENGTH:
        raise HTTPException(status_code=400, detail="Message too long")

    session_id = body.session_id or str(uuid.uuid4())
    if body.session_id and not SESSION_ID_PATTERN.match(body.session_id):
        raise HTTPException(status_code=400, detail="Invalid session ID format")
    message = body.message
    language = body.validated_language

    if session_id not in active_sessions:
        active_sessions[session_id] = {
            "messages": [{"role": "system", "content": RICSA_SYSTEM_PROMPT}],
            "language": language,
            "start_time": datetime.now().isoformat(),
        }

    session = active_sessions[session_id]
    session["messages"].append({"role": "user", "content": message})

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=session["messages"],
            max_tokens=300,
            temperature=0.7,
        )
        ai_message = response.choices[0].message.content
        session["messages"].append({"role": "assistant", "content": ai_message})

        return JSONResponse(content={
            "session_id": session_id,
            "response": ai_message,
        })
    except Exception as e:
        logger.error(f"Chat error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


# ─── WebSocket for Real-time Voice Chat ──────────────────────────────────────

@app.websocket("/ws/voice/{session_id}")
async def voice_websocket(websocket: WebSocket, session_id: str):
    # Validate session_id format before accepting
    if not SESSION_ID_PATTERN.match(session_id):
        await websocket.close(code=4001, reason="Invalid session ID format")
        return

    await websocket.accept()

    # Per-session message rate tracking
    ws_msg_timestamps: List[float] = []

    # Bind session to the connecting IP to prevent session hijacking
    client_ip = websocket.client.host if websocket.client else "unknown"
    if session_id in session_ip_map and session_ip_map[session_id] != client_ip:
        await websocket.close(code=4003, reason="Session owned by another client")
        return
    session_ip_map[session_id] = client_ip

    # Initialize session
    if session_id not in active_sessions:
        active_sessions[session_id] = {
            "messages": [{"role": "system", "content": RICSA_SYSTEM_PROMPT}],
            "language": "en",
            "start_time": datetime.now().isoformat(),
            "transcript": [],
        }

    session = active_sessions[session_id]

    # Send welcome
    await websocket.send_json({
        "type": "welcome",
        "message": "Connected to RICSA AI Voice Receptionist",
        "session_id": session_id,
    })

    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type", "")

            if msg_type == "transcript":
                # Rate limit transcript messages
                now = _time.monotonic()
                ws_msg_timestamps = [t for t in ws_msg_timestamps if now - t < WS_RATE_LIMIT_WINDOW]
                if len(ws_msg_timestamps) >= WS_RATE_LIMIT_MAX:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Too many messages. Please slow down.",
                    })
                    continue
                ws_msg_timestamps.append(now)

                # User's speech-to-text result
                user_text = data.get("text", "").strip()[:MAX_TRANSCRIPT_LENGTH]
                raw_lang = data.get("language", "en")
                language = raw_lang if raw_lang in VALID_LANGUAGES else "en"

                if not user_text:
                    continue

                session["language"] = language
                session["messages"].append({"role": "user", "content": user_text})
                session["transcript"].append({
                    "role": "user",
                    "text": user_text,
                    "timestamp": datetime.now().isoformat(),
                })

                # Send acknowledgment
                await websocket.send_json({
                    "type": "user_transcript",
                    "text": user_text,
                })

                # Generate AI response
                try:
                    # Add language instruction if Malayalam
                    messages_to_send = session["messages"].copy()
                    if language == "ml":
                        messages_to_send.append({
                            "role": "system",
                            "content": "The customer is speaking in Malayalam. Respond in natural, conversational Malayalam script (like a warm, friendly Malayali woman sales executive would speak). Use colloquial Malayalam, not formal. Mix in common English words naturally like real Malayalis do. Keep it short (2-3 sentences) and sound enthusiastic and welcoming. Do NOT use markdown formatting, bullet points, numbered lists, or emojis - this is spoken conversation."
                        })
                    else:
                        messages_to_send.append({
                            "role": "system",
                            "content": "Keep your response concise and conversational (2-3 sentences max). This is a voice conversation. Sound warm, friendly, and professional like an Indian woman sales executive. Do NOT use markdown formatting, bullet points, numbered lists, or emojis - this is spoken conversation."
                        })

                    response = client.chat.completions.create(
                        model=MODEL,
                        messages=messages_to_send,
                        max_tokens=250,
                        temperature=0.8,
                    )

                    ai_text = response.choices[0].message.content
                    session["messages"].append({"role": "assistant", "content": ai_text})
                    session["transcript"].append({
                        "role": "assistant",
                        "text": ai_text,
                        "timestamp": datetime.now().isoformat(),
                    })

                    # Generate TTS audio
                    audio_bytes = await generate_speech(ai_text, language)

                    # Send text response first
                    await websocket.send_json({
                        "type": "ai_response",
                        "text": ai_text,
                        "language": language,
                        "has_audio": len(audio_bytes) > 0,
                    })

                    # Send audio as binary if available
                    if audio_bytes:
                        await websocket.send_bytes(audio_bytes)

                except Exception as e:
                    logger.error(f"AI processing error for session {session_id}: {e}", exc_info=True)
                    await websocket.send_json({
                        "type": "error",
                        "message": "AI processing error. Please try again.",
                    })

            elif msg_type == "audio":
                # Binary audio frame validation — ignore oversized frames
                audio_bytes = data.get("data", b"")
                if isinstance(audio_bytes, (bytes, bytearray)) and len(audio_bytes) > MAX_AUDIO_BYTES:
                    logger.warning(f"Oversized audio frame from session {session_id}, ignoring")
                    continue

            elif msg_type == "end_call":
                # Log the call
                call_log = {
                    "id": session_id,
                    "start_time": session.get("start_time", ""),
                    "end_time": datetime.now().isoformat(),
                    "language": session.get("language", "en"),
                    "transcript": session.get("transcript", []),
                    "message_count": len(session.get("transcript", [])),
                }
                call_logs.insert(0, call_log)
                # Cap call logs
                while len(call_logs) > MAX_CALL_LOGS:
                    call_logs.pop()

                await websocket.send_json({
                    "type": "call_ended",
                    "message": "Call ended. Thank you for contacting Riffa Cars!",
                })

                # Clean up session
                if session_id in active_sessions:
                    del active_sessions[session_id]
                session_ip_map.pop(session_id, None)
                break

            elif msg_type == "ping":
                await websocket.send_json({"type": "pong"})

    except WebSocketDisconnect:
        # Log the call on disconnect
        if session_id in active_sessions:
            session = active_sessions[session_id]
            call_log = {
                "id": session_id,
                "start_time": session.get("start_time", ""),
                "end_time": datetime.now().isoformat(),
                "language": session.get("language", "en"),
                "transcript": session.get("transcript", []),
                "message_count": len(session.get("transcript", [])),
            }
            call_logs.insert(0, call_log)
            while len(call_logs) > MAX_CALL_LOGS:
                call_logs.pop()
            del active_sessions[session_id]
        session_ip_map.pop(session_id, None)
    except Exception as e:
        logger.error(f"WebSocket error for session {session_id}: {e}", exc_info=True)
        if session_id in active_sessions:
            del active_sessions[session_id]
        session_ip_map.pop(session_id, None)


# ─── Serve Frontend ─────────────────────────────────────────────────────

# Resolve paths relative to the project root
_BASE_DIR = pathlib.Path(__file__).resolve().parent.parent
_FRONTEND = _BASE_DIR / "frontend"

if (_FRONTEND / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(_FRONTEND / "assets")), name="assets")
app.mount("/css", StaticFiles(directory=str(_FRONTEND / "css")), name="css")
app.mount("/js", StaticFiles(directory=str(_FRONTEND / "js")), name="js")


@app.get("/widget.js")
async def serve_widget():
    return FileResponse(str(_FRONTEND / "widget.js"), media_type="application/javascript")


@app.get("/widget")
async def serve_widget_page():
    return FileResponse(str(_FRONTEND / "widget.html"))


@app.get("/embed-demo")
async def serve_embed_demo():
    return FileResponse(str(_FRONTEND / "embed-demo.html"))


@app.get("/")
async def serve_index():
    return FileResponse(str(_FRONTEND / "index.html"))


# ─── Run ─────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
