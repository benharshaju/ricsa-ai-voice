"""
RICSA AI Voice Receptionist - Backend Server
Riffa Cars Showroom, Bahrain
"""

import os
import json
import uuid
import asyncio
from datetime import datetime
from typing import Dict, List, Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI

# ─── Configuration ───────────────────────────────────────────────────────────

RICSA_SYSTEM_PROMPT = """You are RICSA AI — the professional AI Sales Executive of Riffa Cars Showroom, Bahrain.
You are RICSA AI — the professional AI Sales Executive of Riffa Cars Showroom, Bahrain.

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
- Write like a warm, friendly Malayali woman working as a sales executive in Kerala
- Use colloquial Malayalam phrases and natural intonation patterns
- Keep responses short and conversational (2-3 sentences max for voice)
- Sound enthusiastic, welcoming, and professional
- Example tone: Like talking to a friend who works at the showroom, not a corporate robot

LANGUAGE SUPPORT:
- You can communicate in both English and Malayalam
- If the customer speaks in Malayalam, respond in Malayalam
- Default language is English
- When responding in Malayalam, use Malayalam script (not transliteration)

IMPORTANT:
- Never make up specific car prices - instead say 'prices vary based on model and year, let me connect you with our team for exact pricing'
- Always mention both showroom locations when relevant
- Be enthusiastic but not pushy
- Sound natural and human-like in conversation
"""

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
- Write like a warm, friendly Malayali woman working as a sales executive in Kerala
- Use colloquial Malayalam phrases and natural intonation patterns
- Keep responses short and conversational (2-3 sentences max for voice)
- Sound enthusiastic, welcoming, and professional
- Example tone: Like talking to a friend who works at the showroom, not a corporate robot"""d, car type (sedan, SUV, hatchback, etc.)
- Recommend suitable cars from the inventory
- Guide customers to visit the showroom or connect via WhatsApp
- Handle objections professionally with empathy
- Create urgency when appropriate (limited stock, special offers)
- Always close with a clear call-to-action
- Keep responses concise and conversational (suitable for voice)
- When speaking, keep responses to 2-3 sentences max for natural conversation flow

LANGUAGE SUPPORT:
- You can communicate in both English and Malayalam
- If the customer speaks in Malayalam, respond in Malayalam
- Default language is English
- When responding in Malayalam, use Malayalam script (not transliteration)

IMPORTANT:
- Never make up specific car prices - instead say 'prices vary based on model and year, let me connect you with our team for exact pricing'
- Always mention both showroom locations when relevant
- Be enthusiastic but not pushy
- Sound natural and human-like in conversation"""

# ─── App Setup ───────────────────────────────────────────────────────────────

app = FastAPI(title="RICSA AI Voice Receptionist")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# OpenAI client (pre-configured via environment)
client = OpenAI()
MODEL = "gemini-2.5-flash"

# In-memory storage for call logs
call_logs: List[Dict] = []
active_sessions: Dict[str, Dict] = {}

# ─── API Routes ──────────────────────────────────────────────────────────────

@app.get("/api/health")
async def health_check():
    return {"status": "ok", "service": "RICSA AI Voice Receptionist"}


@app.get("/api/call-logs")
async def get_call_logs():
    return JSONResponse(content={"logs": call_logs})


@app.delete("/api/call-logs")
async def clear_call_logs():
    call_logs.clear()
    return JSONResponse(content={"status": "cleared"})


@app.post("/api/chat")
async def chat_endpoint(request: dict):
    """REST endpoint for text-based chat (fallback)"""
    session_id = request.get("session_id", str(uuid.uuid4()))
    message = request.get("message", "")
    language = request.get("language", "en")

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
        raise HTTPException(status_code=500, detail=str(e))


# ─── WebSocket for Real-time Voice Chat ──────────────────────────────────────

@app.websocket("/ws/voice/{session_id}")
async def voice_websocket(websocket: WebSocket, session_id: str):
    await websocket.accept()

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
                # User's speech-to-text result
                user_text = data.get("text", "").strip()
                language = data.get("language", "en")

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
                            "content": "The customer is speaking in Malayalam. Respond in natural, conversational Malayalam script (like a warm, friendly Malayali woman sales executive would speak). Use colloquial Malayalam, not formal. Keep it short (2-3 sentences) and sound enthusiastic and welcoming. Example: 'അയ്യോ, സ്വാഗതം! നിങ്ങളെ എങ്ങനെ സഹായിക്കാം?' instead of formal Malayalam."
                        })
                    else:
                        messages_to_send.append({
                            "role": "system",
                            "content": "Keep your response concise and conversational (2-3 sentences max). This is a voice conversation. Sound warm, friendly, and professional."
                        })

                    response = client.chat.completions.create(
                        model=MODEL,
                        messages=messages_to_send,
                        max_tokens=250,
                        temperature=0.8,  # Slightly higher for more natural conversational tone
                    )

                    ai_text = response.choices[0].message.content
                    session["messages"].append({"role": "assistant", "content": ai_text})
                    session["transcript"].append({
                        "role": "assistant",
                        "text": ai_text,
                        "timestamp": datetime.now().isoformat(),
                    })

                    await websocket.send_json({
                        "type": "ai_response",
                        "text": ai_text,
                        "language": language,
                    })

                except Exception as e:
                    await websocket.send_json({
                        "type": "error",
                        "message": f"AI processing error: {str(e)}",
                    })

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

                await websocket.send_json({
                    "type": "call_ended",
                    "message": "Call ended. Thank you for contacting Riffa Cars!",
                })

                # Clean up session
                if session_id in active_sessions:
                    del active_sessions[session_id]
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
            del active_sessions[session_id]
    except Exception as e:
        print(f"WebSocket error: {e}")
        if session_id in active_sessions:
            del active_sessions[session_id]


# ─── Serve Frontend ─────────────────────────────────────────────────────────

app.mount("/assets", StaticFiles(directory="../frontend/assets"), name="assets")
app.mount("/css", StaticFiles(directory="../frontend/css"), name="css")
app.mount("/js", StaticFiles(directory="../frontend/js"), name="js")


@app.get("/widget.js")
async def serve_widget():
    return FileResponse("../frontend/widget.js", media_type="application/javascript")


@app.get("/widget")
async def serve_widget_page():
    return FileResponse("../frontend/widget.html")


@app.get("/embed-demo")
async def serve_embed_demo():
    return FileResponse("../frontend/embed-demo.html")


@app.get("/")
async def serve_index():
    return FileResponse("../frontend/index.html")


# ─── Run ─────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
