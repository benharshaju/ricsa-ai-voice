/**
 * RICSA AI Voice Receptionist — Embeddable Widget
 * Riffa Cars Showroom, Bahrain
 * 
 * Edge TTS Neural Voice Integration
 * - Malayalam: ml-IN-SobhanaNeural
 * - English:  en-IN-NeerjaExpressiveNeural
 * 
 * Usage: <script src="YOUR_DOMAIN/widget.js"></script>
 */

(function() {
    'use strict';

    if (window.__RICSA_WIDGET_LOADED__) return;
    window.__RICSA_WIDGET_LOADED__ = true;

    const WIDGET_ORIGIN = (document.currentScript && document.currentScript.src)
        ? new URL(document.currentScript.src).origin
        : window.location.origin;

    // ─── State ──────────────────────────────────────────────────────────────
    const wState = {
        open: false,
        callActive: false,
        muted: false,
        language: 'en',
        sessionId: null,
        ws: null,
        recognition: null,
        isSpeaking: false,
        isListening: false,
        callStartTime: null,
        timerInterval: null,
        mediaStream: null,
        recognitionRestarting: false,
        currentAudio: null,
        pendingAudio: false,
    };

    // ─── Inject Styles ──────────────────────────────────────────────────────
    const style = document.createElement('style');
    style.textContent = `
        #ricsa-widget-fab {
            position: fixed; bottom: 24px; right: 24px;
            width: 64px; height: 64px; border-radius: 50%;
            background: linear-gradient(135deg, #e94560, #f0c040);
            border: none; cursor: pointer;
            box-shadow: 0 4px 24px rgba(233, 69, 96, 0.4);
            z-index: 99999;
            display: flex; align-items: center; justify-content: center;
            transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            animation: ricsa-pulse 2s infinite;
        }
        #ricsa-widget-fab:hover { transform: scale(1.1); box-shadow: 0 6px 32px rgba(233, 69, 96, 0.5); }
        #ricsa-widget-fab svg { width: 28px; height: 28px; color: white; }
        @keyframes ricsa-pulse {
            0%, 100% { box-shadow: 0 4px 24px rgba(233, 69, 96, 0.4); }
            50% { box-shadow: 0 4px 32px rgba(233, 69, 96, 0.6); }
        }

        #ricsa-widget-panel {
            position: fixed; bottom: 100px; right: 24px;
            width: 380px; max-height: 580px;
            background: #1a1a2e;
            border: 1px solid rgba(255,255,255,0.08);
            border-radius: 20px;
            box-shadow: 0 16px 48px rgba(0,0,0,0.5);
            z-index: 99998;
            display: none; flex-direction: column; overflow: hidden;
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
            color: #fff;
        }
        #ricsa-widget-panel.open { display: flex; animation: ricsa-slideUp 0.3s ease; }

        @keyframes ricsa-slideUp {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .ricsa-w-header {
            display: flex; align-items: center; justify-content: space-between;
            padding: 16px 20px; background: rgba(15,15,26,0.9);
            border-bottom: 1px solid rgba(255,255,255,0.08);
        }
        .ricsa-w-header-left { display: flex; align-items: center; gap: 10px; }
        .ricsa-w-logo {
            width: 36px; height: 36px;
            background: linear-gradient(135deg, #e94560, #f0c040);
            border-radius: 10px;
            display: flex; align-items: center; justify-content: center;
            font-weight: 800; font-size: 14px; color: white;
        }
        .ricsa-w-title { font-size: 15px; font-weight: 700; }
        .ricsa-w-subtitle { font-size: 11px; color: #6b6b80; }
        .ricsa-w-close {
            width: 28px; height: 28px; border-radius: 6px;
            border: 1px solid rgba(255,255,255,0.1); background: transparent;
            color: #6b6b80; cursor: pointer; font-size: 14px;
            display: flex; align-items: center; justify-content: center;
        }
        .ricsa-w-close:hover { background: rgba(244,67,54,0.1); color: #f44336; }

        .ricsa-w-body {
            flex: 1; display: flex; flex-direction: column;
            align-items: center; justify-content: center;
            padding: 24px; min-height: 300px;
        }

        .ricsa-w-avatar {
            width: 80px; height: 80px; border-radius: 50%;
            background: linear-gradient(135deg, #16213e, #1a1a2e);
            border: 2px solid rgba(255,255,255,0.1);
            display: flex; align-items: center; justify-content: center;
            margin-bottom: 16px; transition: all 0.3s;
        }
        .ricsa-w-avatar svg { width: 36px; height: 36px; color: #e94560; }
        .ricsa-w-avatar.active { border-color: #e94560; box-shadow: 0 0 30px rgba(233,69,96,0.3); }
        .ricsa-w-avatar.speaking { border-color: #00c853; box-shadow: 0 0 30px rgba(0,200,83,0.3); }

        .ricsa-w-name { font-size: 18px; font-weight: 700; margin-bottom: 4px; }
        .ricsa-w-role { font-size: 12px; color: #a0a0b8; margin-bottom: 8px; }
        .ricsa-w-timer { font-size: 24px; font-weight: 300; color: #6b6b80; display: none; margin-bottom: 4px; font-variant-numeric: tabular-nums; }
        .ricsa-w-timer.active { display: block; color: #fff; }
        .ricsa-w-status { font-size: 12px; color: #6b6b80; margin-bottom: 20px; min-height: 18px; }
        .ricsa-w-status.listening { color: #e94560; }
        .ricsa-w-status.processing { color: #ff9800; }
        .ricsa-w-status.speaking { color: #00c853; }

        .ricsa-w-controls { display: flex; gap: 12px; align-items: center; }
        .ricsa-w-btn {
            width: 52px; height: 52px; border-radius: 50%; border: none;
            cursor: pointer; display: flex; align-items: center; justify-content: center;
            transition: all 0.3s;
        }
        .ricsa-w-btn svg { width: 24px; height: 24px; }
        .ricsa-w-btn-call { background: linear-gradient(135deg, #00c853, #00e676); color: white; box-shadow: 0 4px 16px rgba(0,200,83,0.3); }
        .ricsa-w-btn-end { background: linear-gradient(135deg, #f44336, #ff5252); color: white; display: none; }
        .ricsa-w-btn-mute {
            width: 40px; height: 40px;
            background: rgba(255,255,255,0.05);
            border: 1px solid rgba(255,255,255,0.1);
            color: #a0a0b8; display: none;
        }
        .ricsa-w-btn-mute.muted { background: rgba(244,67,54,0.2); border-color: #f44336; color: #f44336; }
        .ricsa-w-btn:hover { transform: scale(1.1); }

        .ricsa-w-transcript { width: 100%; max-height: 140px; overflow-y: auto; margin-top: 16px; display: none; }
        .ricsa-w-transcript.active { display: block; }
        .ricsa-w-bubble {
            padding: 8px 12px; border-radius: 10px; margin-bottom: 6px;
            font-size: 13px; line-height: 1.4; animation: ricsa-slideUp 0.3s ease; max-width: 90%;
        }
        .ricsa-w-bubble.user { background: rgba(233,69,96,0.15); border: 1px solid rgba(233,69,96,0.2); margin-left: auto; }
        .ricsa-w-bubble.ai { background: rgba(240,192,64,0.1); border: 1px solid rgba(240,192,64,0.15); }
        .ricsa-w-bubble .role { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 2px; }
        .ricsa-w-bubble.user .role { color: #e94560; }
        .ricsa-w-bubble.ai .role { color: #f0c040; }

        .ricsa-w-footer {
            padding: 12px 20px; border-top: 1px solid rgba(255,255,255,0.08);
            display: flex; justify-content: space-between; align-items: center;
        }
        .ricsa-w-lang {
            display: flex; background: rgba(15,15,26,0.8);
            border-radius: 6px; border: 1px solid rgba(255,255,255,0.08); overflow: hidden;
        }
        .ricsa-w-lang-btn {
            padding: 4px 10px; font-size: 11px; font-weight: 600;
            border: none; background: transparent; color: #6b6b80;
            cursor: pointer; transition: all 0.2s;
        }
        .ricsa-w-lang-btn.active { background: #e94560; color: white; }
        .ricsa-w-powered { font-size: 10px; color: #6b6b80; }
        .ricsa-w-powered a { color: #e94560; text-decoration: none; }

        .ricsa-w-transcript::-webkit-scrollbar { width: 4px; }
        .ricsa-w-transcript::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 2px; }

        @media (max-width: 420px) {
            #ricsa-widget-panel { width: calc(100vw - 32px); right: 16px; bottom: 96px; }
        }
    `;
    document.head.appendChild(style);

    // ─── Load Font ──────────────────────────────────────────────────────────
    if (!document.querySelector('link[href*="Inter"]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap';
        document.head.appendChild(link);
    }

    // ─── Create DOM ─────────────────────────────────────────────────────────
    const fab = document.createElement('button');
    fab.id = 'ricsa-widget-fab';
    fab.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z"/></svg>`;
    fab.onclick = togglePanel;
    document.body.appendChild(fab);

    const panel = document.createElement('div');
    panel.id = 'ricsa-widget-panel';
    panel.innerHTML = `
        <div class="ricsa-w-header">
            <div class="ricsa-w-header-left">
                <div class="ricsa-w-logo">RC</div>
                <div>
                    <div class="ricsa-w-title">RICSA AI</div>
                    <div class="ricsa-w-subtitle">Riffa Cars Showroom</div>
                </div>
            </div>
            <button class="ricsa-w-close" id="ricsa-w-close">&#10005;</button>
        </div>
        <div class="ricsa-w-body">
            <div class="ricsa-w-avatar" id="ricsa-w-avatar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z"/>
                </svg>
            </div>
            <div class="ricsa-w-name">RICSA AI</div>
            <div class="ricsa-w-role">AI Sales Executive</div>
            <div class="ricsa-w-timer" id="ricsa-w-timer">00:00</div>
            <div class="ricsa-w-status" id="ricsa-w-status">Tap to start a voice call</div>
            <div class="ricsa-w-controls">
                <button class="ricsa-w-btn ricsa-w-btn-mute" id="ricsa-w-mute" onclick="window.__ricsa_toggleMute()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z"/>
                    </svg>
                </button>
                <button class="ricsa-w-btn ricsa-w-btn-call" id="ricsa-w-call" onclick="window.__ricsa_startCall()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z"/>
                    </svg>
                </button>
                <button class="ricsa-w-btn ricsa-w-btn-end" id="ricsa-w-end" onclick="window.__ricsa_endCall()">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                        <path d="M1.5 4.5a3 3 0 013-3h1.372c.86 0 1.61.586 1.819 1.42l1.105 4.423a1.875 1.875 0 01-.694 1.955l-1.293.97c-.135.101-.164.249-.126.352a11.285 11.285 0 006.697 6.697c.103.038.25.009.352-.126l.97-1.293a1.875 1.875 0 011.955-.694l4.423 1.105c.834.209 1.42.959 1.42 1.82V19.5a3 3 0 01-3 3h-2.25C8.552 22.5 1.5 15.448 1.5 6.75V4.5z"/>
                        <line x1="3" y1="3" x2="21" y2="21" stroke="white" stroke-width="2.5"/>
                    </svg>
                </button>
            </div>
            <div class="ricsa-w-transcript" id="ricsa-w-transcript"></div>
        </div>
        <div class="ricsa-w-footer">
            <div class="ricsa-w-lang">
                <button class="ricsa-w-lang-btn active" data-lang="en" onclick="window.__ricsa_setLang('en')">EN</button>
                <button class="ricsa-w-lang-btn" data-lang="ml" onclick="window.__ricsa_setLang('ml')">ML</button>
            </div>
            <div class="ricsa-w-powered">Powered by <a href="${WIDGET_ORIGIN}" target="_blank">RICSA AI</a></div>
        </div>
    `;
    document.body.appendChild(panel);

    // ─── Widget Functions ───────────────────────────────────────────────────

    function togglePanel() {
        wState.open = !wState.open;
        panel.classList.toggle('open', wState.open);
    }

    document.getElementById('ricsa-w-close').onclick = () => {
        wState.open = false;
        panel.classList.remove('open');
    };

    // ─── Widget Speech Recognition ──────────────────────────────────────────

    function wInitRecognition() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) { alert('Speech Recognition not supported. Use Chrome.'); return false; }

        wState.recognition = new SR();
        wState.recognition.continuous = true;
        wState.recognition.interimResults = true;
        wState.recognition.lang = wState.language === 'ml' ? 'ml-IN' : 'en-US';

        let finalT = '';
        let silenceTimer = null;

        wState.recognition.onstart = () => {
            wState.isListening = true;
            wState.recognitionRestarting = false;
        };

        wState.recognition.onresult = (e) => {
            if (wState.isSpeaking || wState.muted) return;
            let interim = '';
            finalT = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
                if (e.results[i].isFinal) finalT += e.results[i][0].transcript;
                else interim += e.results[i][0].transcript;
            }
            if (interim) wSetStatus(`"${interim}"`, 'listening');
            if (silenceTimer) clearTimeout(silenceTimer);
            if (finalT.trim()) {
                silenceTimer = setTimeout(() => {
                    wSendTranscript(finalT.trim());
                    finalT = '';
                }, 800);
            }
        };

        wState.recognition.onerror = (e) => {
            if (e.error === 'not-allowed') { wSetStatus('Mic access denied', ''); window.__ricsa_endCall(); }
            else if (wState.callActive && !wState.isSpeaking) wRestartRecognition();
        };

        wState.recognition.onend = () => {
            wState.isListening = false;
            if (wState.callActive && !wState.isSpeaking && !wState.recognitionRestarting) wRestartRecognition();
        };

        return true;
    }

    function wRestartRecognition() {
        if (wState.recognitionRestarting || !wState.callActive) return;
        wState.recognitionRestarting = true;
        setTimeout(() => {
            if (wState.callActive && !wState.isSpeaking) wStartListening();
            wState.recognitionRestarting = false;
        }, 300);
    }

    function wStartListening() {
        if (!wState.recognition || wState.isSpeaking || !wState.callActive) return;
        try {
            wState.recognition.lang = wState.language === 'ml' ? 'ml-IN' : 'en-US';
            wState.recognition.start();
        } catch (e) {}
    }

    function wStopListening() {
        try { wState.recognition && wState.recognition.stop(); } catch (e) {}
        wState.isListening = false;
    }

    function wSendTranscript(text) {
        if (!wState.ws || wState.ws.readyState !== WebSocket.OPEN || !text || text.length < 2) return;
        wSetStatus('Processing...', 'processing');
        wState.ws.send(JSON.stringify({ type: 'transcript', text, language: wState.language }));
    }

    // ─── Widget TTS (Edge TTS via Server) ───────────────────────────────────

    function wStopAudio() {
        if (wState.currentAudio) {
            try {
                wState.currentAudio.pause();
                wState.currentAudio.currentTime = 0;
            } catch (e) {}
            wState.currentAudio = null;
        }
        try { window.speechSynthesis.cancel(); } catch (e) {}
    }

    function wPlayAudioBlob(blob) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            wState.currentAudio = audio;

            audio.onplay = () => {
                wState.isSpeaking = true;
                wSetAvatar('speaking');
                wSetStatus('RICSA AI speaking...', 'speaking');
            };

            audio.onended = () => {
                wState.isSpeaking = false;
                wState.currentAudio = null;
                URL.revokeObjectURL(url);
                if (wState.callActive) {
                    wSetAvatar('active');
                    wSetStatus('Listening...', 'listening');
                    wStartListening();
                }
                resolve();
            };

            audio.onerror = (e) => {
                wState.isSpeaking = false;
                wState.currentAudio = null;
                URL.revokeObjectURL(url);
                reject(e);
            };

            audio.play().catch(reject);
        });
    }

    function wPlayAudioBytes(arrayBuffer) {
        const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
        return wPlayAudioBlob(blob);
    }

    /**
     * Speak using Edge TTS via /api/tts endpoint (for greeting)
     */
    function wSpeak(text, lang) {
        wState.isSpeaking = true;
        wStopListening();
        wSetAvatar('speaking');
        wSetStatus('RICSA AI speaking...', 'speaking');

        // Use server-side Edge TTS
        const apiUrl = WIDGET_ORIGIN + '/api/tts';
        fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, language: lang }),
        })
        .then(res => {
            if (!res.ok) throw new Error('TTS API error');
            return res.blob();
        })
        .then(blob => wPlayAudioBlob(blob))
        .catch(err => {
            console.warn('[Widget TTS] Edge TTS failed, using browser fallback:', err.message);
            wSpeakBrowser(text, lang);
        });
    }

    /**
     * Browser SpeechSynthesis fallback
     */
    function wSpeakBrowser(text, lang) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.rate = lang === 'ml' ? 0.9 : 0.95;
        u.pitch = lang === 'ml' ? 1.15 : 1.1;
        u.volume = 1.0;
        u.lang = lang === 'ml' ? 'ml-IN' : 'en-IN';

        const voices = window.speechSynthesis.getVoices();
        const lp = lang === 'ml' ? 'ml' : 'en';
        let v = voices.find(v => v.lang.startsWith(lp) && (v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('neerja')));
        if (!v) v = voices.find(v => v.lang.startsWith(lp) && !v.name.toLowerCase().includes('male'));
        if (!v) v = voices.find(v => v.lang.startsWith(lp));
        if (v) u.voice = v;

        u.onstart = () => { wSetAvatar('speaking'); wSetStatus('RICSA AI speaking...', 'speaking'); };
        u.onend = () => {
            wState.isSpeaking = false;
            if (wState.callActive) { wSetAvatar('active'); wSetStatus('Listening...', 'listening'); wStartListening(); }
        };
        u.onerror = () => {
            wState.isSpeaking = false;
            if (wState.callActive) { wSetAvatar('active'); wStartListening(); }
        };

        window.speechSynthesis.speak(u);
    }

    // ─── Widget WebSocket ───────────────────────────────────────────────────

    function wConnectWS() {
        return new Promise((resolve, reject) => {
            wState.sessionId = 'wgt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
            const url = `${proto}//${WIDGET_ORIGIN.replace(/^https?:\/\//, '')}/ws/voice/${wState.sessionId}`;
            wState.ws = new WebSocket(url);
            wState.ws.binaryType = 'arraybuffer';

            wState.ws.onopen = () => resolve();

            wState.ws.onmessage = (e) => {
                if (e.data instanceof ArrayBuffer) {
                    // Binary audio from Edge TTS via WebSocket
                    wState.isSpeaking = true;
                    wStopListening();
                    wPlayAudioBytes(e.data).catch(err => {
                        console.warn('[Widget] Audio playback failed:', err);
                        wState.isSpeaking = false;
                        if (wState.callActive) { wSetAvatar('active'); wStartListening(); }
                    });
                } else {
                    try {
                        const d = JSON.parse(e.data);
                        if (d.type === 'ai_response') {
                            wAddBubble('ai', d.text);
                            if (d.has_audio) {
                                // Audio will arrive as next binary message
                                wState.pendingAudio = true;
                                wSetAvatar('speaking');
                                wSetStatus('RICSA AI speaking...', 'speaking');
                            } else {
                                // No server audio, use client-side TTS
                                wSpeak(d.text, d.language || wState.language);
                            }
                        } else if (d.type === 'user_transcript') {
                            wAddBubble('user', d.text);
                        } else if (d.type === 'error') {
                            wSetStatus('Error. Try again.', '');
                            setTimeout(() => wStartListening(), 1000);
                        }
                    } catch (err) {
                        console.warn('[Widget WS] Parse error:', err);
                    }
                }
            };

            wState.ws.onerror = () => reject();
            wState.ws.onclose = () => { if (wState.callActive) window.__ricsa_endCall(); };
        });
    }

    // ─── Widget UI Helpers ──────────────────────────────────────────────────

    function wSetStatus(text, cls) {
        const el = document.getElementById('ricsa-w-status');
        el.textContent = text;
        el.className = 'ricsa-w-status' + (cls ? ' ' + cls : '');
    }

    function wSetAvatar(st) {
        const el = document.getElementById('ricsa-w-avatar');
        el.classList.remove('active', 'speaking');
        if (st) el.classList.add(st);
    }

    function wAddBubble(role, text) {
        const container = document.getElementById('ricsa-w-transcript');
        const b = document.createElement('div');
        b.className = `ricsa-w-bubble ${role}`;
        b.innerHTML = `<div class="role">${role === 'user' ? 'You' : 'RICSA AI'}</div><div>${text}</div>`;
        container.appendChild(b);
        container.scrollTop = container.scrollHeight;
    }

    function wUpdateTimer() {
        const elapsed = Math.floor((Date.now() - wState.callStartTime) / 1000);
        const m = String(Math.floor(elapsed / 60)).padStart(2, '0');
        const s = String(elapsed % 60).padStart(2, '0');
        document.getElementById('ricsa-w-timer').textContent = `${m}:${s}`;
    }

    // ─── Widget Call Controls ───────────────────────────────────────────────

    window.__ricsa_startCall = async function() {
        if (wState.callActive) return;
        wSetStatus('Connecting...', '');

        try {
            if (!wInitRecognition()) return;
            wState.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            await wConnectWS();

            wState.callActive = true;
            wState.callStartTime = Date.now();

            document.getElementById('ricsa-w-call').style.display = 'none';
            document.getElementById('ricsa-w-end').style.display = 'flex';
            document.getElementById('ricsa-w-mute').style.display = 'flex';
            document.getElementById('ricsa-w-timer').classList.add('active');
            document.getElementById('ricsa-w-transcript').classList.add('active');
            document.getElementById('ricsa-w-transcript').innerHTML = '';

            wState.timerInterval = setInterval(wUpdateTimer, 1000);
            wSetAvatar('speaking');

            const greeting = wState.language === 'ml'
                ? 'നമസ്കാരം! റിഫ കാർസിലേക്ക് സ്വാഗതം. ഞാൻ RICSA AI ആണ്. എങ്ങനെ സഹായിക്കാം?'
                : 'Welcome to Riffa Cars! I am RICSA AI. How can I help you find your perfect car?';
            wAddBubble('ai', greeting);
            wSpeak(greeting, wState.language);
        } catch (e) {
            wSetStatus('Failed to connect. Try again.', '');
            console.error(e);
        }
    };

    window.__ricsa_endCall = function() {
        if (!wState.callActive) return;
        wState.callActive = false;
        wStopAudio();
        wState.isSpeaking = false;
        wStopListening();
        if (wState.ws && wState.ws.readyState === WebSocket.OPEN) {
            wState.ws.send(JSON.stringify({ type: 'end_call' }));
            wState.ws.close();
        }
        if (wState.mediaStream) { wState.mediaStream.getTracks().forEach(t => t.stop()); wState.mediaStream = null; }
        if (wState.timerInterval) { clearInterval(wState.timerInterval); wState.timerInterval = null; }

        document.getElementById('ricsa-w-call').style.display = 'flex';
        document.getElementById('ricsa-w-end').style.display = 'none';
        document.getElementById('ricsa-w-mute').style.display = 'none';
        document.getElementById('ricsa-w-timer').classList.remove('active');
        wSetAvatar(null);
        wSetStatus('Call ended. Tap to call again.', '');
        wState.muted = false;
        document.getElementById('ricsa-w-mute').classList.remove('muted');
    };

    window.__ricsa_toggleMute = function() {
        wState.muted = !wState.muted;
        document.getElementById('ricsa-w-mute').classList.toggle('muted', wState.muted);
        if (wState.muted) { wStopListening(); wSetStatus('Muted', ''); }
        else { wStartListening(); wSetStatus('Listening...', 'listening'); }
    };

    window.__ricsa_setLang = function(lang) {
        wState.language = lang;
        panel.querySelectorAll('.ricsa-w-lang-btn').forEach(b => b.classList.toggle('active', b.dataset.lang === lang));
        if (wState.recognition && wState.callActive) {
            try { wState.recognition.lang = lang === 'ml' ? 'ml-IN' : 'en-US'; } catch (e) {}
        }
    };

    // Preload browser voices as fallback
    if (window.speechSynthesis) window.speechSynthesis.getVoices();

})();
