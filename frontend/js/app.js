/**
 * RICSA AI Voice Receptionist — Main Application
 * Riffa Cars Showroom, Bahrain
 * 
 * Features:
 * - WebSocket real-time communication with binary audio streaming
 * - Web Speech API for STT (Speech-to-Text)
 * - Edge TTS Neural voices via server (ml-IN-SobhanaNeural, en-IN-NeerjaExpressiveNeural)
 * - Audio waveform visualization
 * - Speaker toggle button for audio on/off
 * - Call timer, history, and transcript
 */

// ═══════════════════════════════════════════════════════════════════════════
// State
// ═══════════════════════════════════════════════════════════════════════════

const state = {
    callActive: false,
    muted: false,
    speakerOn: true,   // Speaker/audio output toggle
    language: 'en',
    sessionId: null,
    ws: null,
    recognition: null,
    audioContext: null,
    analyser: null,
    microphone: null,
    mediaStream: null,
    animationFrame: null,
    timerInterval: null,
    callStartTime: null,
    isListening: false,
    isSpeaking: false,
    isProcessing: false,
    callLogs: [],
    recognitionRestarting: false,
    pendingAudio: false,
};

// ═══════════════════════════════════════════════════════════════════════════
// DOM Elements
// ═══════════════════════════════════════════════════════════════════════════

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const els = {
    aiAvatar: $('#aiAvatar'),
    voiceRings: $('#voiceRings'),
    callTimer: $('#callTimer'),
    callStatus: $('#callStatus'),
    waveformContainer: $('#waveformContainer'),
    waveformCanvas: $('#waveformCanvas'),
    btnStart: $('#btnStart'),
    btnEnd: $('#btnEnd'),
    btnMute: $('#btnMute'),
    btnSpeaker: $('#btnSpeaker'),
    liveTranscript: $('#liveTranscript'),
    callLogList: $('#callLogList'),
    modalOverlay: $('#modalOverlay'),
    modalTitle: $('#modalTitle'),
    modalBody: $('#modalBody'),
    embedCode: $('#embedCode'),
    widgetUrl: $('#widgetUrl'),
};

// ═══════════════════════════════════════════════════════════════════════════
// Utility — Escape HTML to prevent XSS
// ═══════════════════════════════════════════════════════════════════════════

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ═══════════════════════════════════════════════════════════════════════════
// Language
// ═══════════════════════════════════════════════════════════════════════════

function setLanguage(lang) {
    state.language = lang;
    $$('.lang-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.lang === lang);
    });

    // Update recognition language if active
    if (state.recognition && state.callActive) {
        try {
            state.recognition.lang = lang === 'ml' ? 'ml-IN' : 'en-US';
        } catch (e) { /* ignore */ }
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// Speaker Toggle
// ═══════════════════════════════════════════════════════════════════════════

function toggleSpeaker() {
    state.speakerOn = !state.speakerOn;
    TTSUtils.setAudioEnabled(state.speakerOn);

    if (els.btnSpeaker) {
        els.btnSpeaker.classList.toggle('speaker-off', !state.speakerOn);
        els.btnSpeaker.setAttribute('data-tooltip', state.speakerOn ? 'Speaker On' : 'Speaker Off');
    }

    if (!state.speakerOn && state.isSpeaking) {
        // Stop current audio immediately
        TTSUtils.stop();
        state.isSpeaking = false;
        if (state.callActive) {
            setCallState('listening');
            setStatus('Listening...', 'listening');
            startListening();
        }
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// WebSocket Connection
// ═══════════════════════════════════════════════════════════════════════════

function connectWebSocket() {
    return new Promise((resolve, reject) => {
        state.sessionId = 'call_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${location.host}/ws/voice/${state.sessionId}`;

        state.ws = new WebSocket(wsUrl);
        state.ws.binaryType = 'arraybuffer';  // Enable binary audio reception

        state.ws.onopen = () => {
            console.log('[WS] Connected');
            resolve();
        };

        state.ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                // Binary audio data from Edge TTS
                handleAudioData(event.data);
            } else {
                // JSON message
                try {
                    const data = JSON.parse(event.data);
                    handleWSMessage(data);
                } catch (e) {
                    console.warn('[WS] Failed to parse message:', e);
                }
            }
        };

        state.ws.onerror = (err) => {
            console.error('[WS] Error:', err);
            reject(err);
        };

        state.ws.onclose = () => {
            console.log('[WS] Disconnected');
            if (state.callActive) {
                endCall();
            }
        };
    });
}

function handleWSMessage(data) {
    switch (data.type) {
        case 'welcome':
            console.log('[WS] Welcome:', data.message);
            break;

        case 'user_transcript':
            addTranscriptBubble('user', data.text);
            break;

        case 'ai_response':
            addTranscriptBubble('ai', data.text);
            state.isProcessing = false;
            if (data.has_audio) {
                // Audio will arrive as next binary message
                state.pendingAudio = true;
                setCallState('speaking');
                setStatus('RICSA AI is speaking...', 'speaking');
            } else {
                // No server audio — use client-side TTS
                setCallState('speaking');
                speakTextClientSide(data.text, data.language || state.language);
            }
            break;

        case 'error':
            console.error('[WS] Error:', data.message);
            state.isProcessing = false;
            setCallState('listening');
            setStatus('Error occurred. Please try again.', '');
            setTimeout(() => startListening(), 1000);
            break;

        case 'call_ended':
            console.log('[WS] Call ended');
            break;
    }
}

/**
 * Handle binary audio data received from WebSocket (Edge TTS)
 */
function handleAudioData(arrayBuffer) {
    if (!state.callActive) return;

    state.isSpeaking = true;
    state.pendingAudio = false;
    stopListening();

    // If speaker is off, skip playback but continue flow
    if (!state.speakerOn) {
        state.isSpeaking = false;
        if (state.callActive) {
            setCallState('listening');
            setStatus('Listening...', 'listening');
            startListening();
        }
        return;
    }

    setCallState('speaking');
    setStatus('RICSA AI is speaking...', 'speaking');

    TTSUtils.playAudioBytes(arrayBuffer, {
        onstart: () => {
            console.log('[TTS] Playing Edge TTS audio');
        },
        onend: () => {
            state.isSpeaking = false;
            if (state.callActive) {
                setCallState('listening');
                setStatus('Listening...', 'listening');
                startListening();
            }
        },
        onerror: (e) => {
            console.warn('[TTS] Audio playback error:', e);
            state.isSpeaking = false;
            if (state.callActive) {
                setCallState('listening');
                setStatus('Listening...', 'listening');
                startListening();
            }
        },
    }).catch(err => {
        console.error('[TTS] Failed to play audio:', err);
        state.isSpeaking = false;
        if (state.callActive) {
            setCallState('listening');
            setStatus('Listening...', 'listening');
            startListening();
        }
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// Speech Recognition (STT)
// ═══════════════════════════════════════════════════════════════════════════

function initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        alert('Speech Recognition is not supported in this browser. Please use Chrome or Edge.');
        return false;
    }

    state.recognition = new SpeechRecognition();
    state.recognition.continuous = true;
    state.recognition.interimResults = true;
    state.recognition.lang = state.language === 'ml' ? 'ml-IN' : 'en-US';
    state.recognition.maxAlternatives = 1;

    let finalTranscript = '';
    let silenceTimer = null;

    state.recognition.onstart = () => {
        state.isListening = true;
        state.recognitionRestarting = false;
        if (!state.isSpeaking && state.callActive) {
            setCallState('listening');
        }
    };

    state.recognition.onresult = (event) => {
        if (state.isSpeaking || state.muted) return;

        let interim = '';
        finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
            const transcript = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
                finalTranscript += transcript;
            } else {
                interim += transcript;
            }
        }

        // Show interim results
        if (interim) {
            setStatus(`"${interim}"`, 'listening');
        }

        // Clear previous silence timer
        if (silenceTimer) clearTimeout(silenceTimer);

        // When we have final transcript, send after brief pause
        if (finalTranscript.trim()) {
            silenceTimer = setTimeout(() => {
                sendTranscript(finalTranscript.trim());
                finalTranscript = '';
            }, 800);
        }
    };

    state.recognition.onerror = (event) => {
        console.warn('[STT] Error:', event.error);
        if (event.error === 'not-allowed') {
            setStatus('Microphone access denied. Please allow microphone.', '');
            endCall();
        } else if (event.error === 'no-speech') {
            if (state.callActive && !state.isSpeaking) {
                restartRecognition();
            }
        } else if (event.error === 'aborted') {
            if (state.callActive && !state.isSpeaking && !state.recognitionRestarting) {
                restartRecognition();
            }
        }
    };

    state.recognition.onend = () => {
        state.isListening = false;
        if (state.callActive && !state.isSpeaking && !state.recognitionRestarting) {
            restartRecognition();
        }
    };

    return true;
}

function restartRecognition() {
    if (state.recognitionRestarting || !state.callActive) return;
    state.recognitionRestarting = true;
    setTimeout(() => {
        if (state.callActive && !state.isSpeaking) {
            startListening();
        }
        state.recognitionRestarting = false;
    }, 300);
}

function startListening() {
    if (!state.recognition || state.isSpeaking || !state.callActive) return;
    try {
        state.recognition.lang = state.language === 'ml' ? 'ml-IN' : 'en-US';
        state.recognition.start();
    } catch (e) {
        // Already started, ignore
    }
}

function stopListening() {
    if (!state.recognition) return;
    try {
        state.recognition.stop();
    } catch (e) { /* ignore */ }
    state.isListening = false;
}

function sendTranscript(text) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    if (!text || text.length < 2) return;

    state.isProcessing = true;
    setCallState('processing');
    setStatus('Processing...', 'processing');

    state.ws.send(JSON.stringify({
        type: 'transcript',
        text: text,
        language: state.language,
    }));
}

// ═══════════════════════════════════════════════════════════════════════════
// Text-to-Speech — Client-side fallback (used for greeting & when WS audio fails)
// ═══════════════════════════════════════════════════════════════════════════

function speakTextClientSide(text, language) {
    if (!state.speakerOn) {
        state.isSpeaking = false;
        if (state.callActive) {
            setCallState('listening');
            setStatus('Listening...', 'listening');
            startListening();
        }
        return;
    }

    state.isSpeaking = true;
    stopListening();

    TTSUtils.speak(text, language, {
        onstart: () => {
            setCallState('speaking');
            setStatus('RICSA AI is speaking...', 'speaking');
        },
        onend: () => {
            state.isSpeaking = false;
            if (state.callActive) {
                setCallState('listening');
                setStatus('Listening...', 'listening');
                startListening();
            }
        },
        onerror: (e) => {
            console.warn('[TTS] Error:', e);
            state.isSpeaking = false;
            if (state.callActive) {
                setCallState('listening');
                setStatus('Listening...', 'listening');
                startListening();
            }
        },
    }).catch(err => {
        console.error('[TTS] Failed to speak:', err);
        state.isSpeaking = false;
        if (state.callActive) {
            setCallState('listening');
            setStatus('Listening...', 'listening');
            startListening();
        }
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// Audio Visualization
// ═══════════════════════════════════════════════════════════════════════════

async function initAudioVisualization() {
    try {
        state.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        state.analyser = state.audioContext.createAnalyser();
        state.analyser.fftSize = 256;
        state.analyser.smoothingTimeConstant = 0.8;

        state.microphone = state.audioContext.createMediaStreamSource(state.mediaStream);
        state.microphone.connect(state.analyser);

        drawWaveform();
        return true;
    } catch (err) {
        console.error('[Audio] Failed to init:', err);
        return false;
    }
}

function drawWaveform() {
    if (!state.analyser || !state.callActive) return;

    const canvas = els.waveformCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const bufferLength = state.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    // Set canvas size
    canvas.width = canvas.offsetWidth * 2;
    canvas.height = canvas.offsetHeight * 2;
    ctx.scale(2, 2);

    const width = canvas.offsetWidth;
    const height = canvas.offsetHeight;

    function draw() {
        if (!state.callActive) return;
        state.animationFrame = requestAnimationFrame(draw);

        state.analyser.getByteFrequencyData(dataArray);

        ctx.clearRect(0, 0, width, height);

        const barCount = 60;
        const barWidth = width / barCount - 2;
        const centerY = height / 2;

        for (let i = 0; i < barCount; i++) {
            const dataIndex = Math.floor(i * bufferLength / barCount);
            let barHeight = (dataArray[dataIndex] / 255) * (height * 0.8);

            if (state.muted) barHeight = 2;
            if (state.isSpeaking) {
                barHeight = Math.sin(Date.now() / 100 + i * 0.3) * 15 + 20;
            }

            const x = i * (barWidth + 2);
            const halfBar = barHeight / 2;

            let color;
            if (state.isSpeaking) {
                const hue = 45 + Math.sin(i * 0.1) * 10;
                color = `hsla(${hue}, 80%, 60%, 0.8)`;
            } else {
                const hue = 350 + Math.sin(i * 0.1) * 10;
                color = `hsla(${hue}, 70%, 55%, 0.8)`;
            }

            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(x, centerY - halfBar, barWidth, barHeight, 2);
            ctx.fill();
        }
    }

    draw();
}

function stopAudioVisualization() {
    if (state.animationFrame) {
        cancelAnimationFrame(state.animationFrame);
        state.animationFrame = null;
    }
    if (state.mediaStream) {
        state.mediaStream.getTracks().forEach(t => t.stop());
        state.mediaStream = null;
    }
    if (state.audioContext) {
        state.audioContext.close().catch(() => {});
        state.audioContext = null;
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// Call Management
// ═══════════════════════════════════════════════════════════════════════════

async function startCall() {
    if (state.callActive) return;

    setStatus('Connecting...', '');

    try {
        // Initialize speech recognition
        if (!initSpeechRecognition()) return;

        // Connect WebSocket
        await connectWebSocket();

        // Initialize audio
        await initAudioVisualization();

        // Update state
        state.callActive = true;
        state.callStartTime = Date.now();

        // Update UI
        els.btnStart.style.display = 'none';
        els.btnEnd.style.display = 'flex';
        els.btnMute.style.display = 'flex';
        if (els.btnSpeaker) els.btnSpeaker.style.display = 'flex';
        els.callTimer.classList.add('active');
        els.waveformContainer.classList.add('active');
        els.liveTranscript.classList.add('active');
        els.liveTranscript.innerHTML = '';
        els.aiAvatar.classList.add('active');
        els.voiceRings.classList.add('active');

        // Start timer
        startTimer();

        // Greet the user with Edge TTS
        setCallState('speaking');
        const greeting = state.language === 'ml'
            ? 'നമസ്കാരം! റിഫ കാർസ് ഷോറൂമിലേക്ക് സ്വാഗതം. ഞാൻ RICSA AI ആണ്. നിങ്ങളെ എങ്ങനെ സഹായിക്കാം?'
            : 'Welcome to Riffa Cars Showroom! I am RICSA AI, your personal sales assistant. How can I help you find your perfect car today?';

        addTranscriptBubble('ai', greeting);
        speakTextClientSide(greeting, state.language);

    } catch (err) {
        console.error('[Call] Failed to start:', err);
        setStatus('Failed to connect. Please try again.', '');
        resetCallUI();
    }
}

function endCall() {
    if (!state.callActive) return;

    state.callActive = false;

    // Stop all audio
    TTSUtils.stop();
    state.isSpeaking = false;
    state.isProcessing = false;
    state.pendingAudio = false;

    // Stop listening
    stopListening();

    // Send end call message
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        try {
            state.ws.send(JSON.stringify({ type: 'end_call' }));
            state.ws.close();
        } catch (e) { /* ignore */ }
    }

    // Stop audio
    stopAudioVisualization();

    // Stop timer
    stopTimer();

    // Reset UI
    resetCallUI();
    setStatus('Call ended. Tap to start a new call.', '');

    // Refresh call logs
    fetchCallLogs();
}

function resetCallUI() {
    els.btnStart.style.display = 'flex';
    els.btnEnd.style.display = 'none';
    els.btnMute.style.display = 'none';
    if (els.btnSpeaker) els.btnSpeaker.style.display = 'none';
    els.callTimer.classList.remove('active');
    els.waveformContainer.classList.remove('active');
    els.aiAvatar.classList.remove('active', 'speaking');
    els.voiceRings.classList.remove('active');
    state.muted = false;
    els.btnMute.classList.remove('muted');
}

function toggleMute() {
    state.muted = !state.muted;
    els.btnMute.classList.toggle('muted', state.muted);
    els.btnMute.setAttribute('data-tooltip', state.muted ? 'Unmute' : 'Mute');

    if (state.muted) {
        stopListening();
        setStatus('Muted', '');
    } else {
        startListening();
        setStatus('Listening...', 'listening');
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// Call State & UI Updates
// ═══════════════════════════════════════════════════════════════════════════

function setCallState(callState) {
    els.aiAvatar.classList.remove('active', 'speaking');
    els.callStatus.className = 'call-status-text';

    switch (callState) {
        case 'listening':
            els.aiAvatar.classList.add('active');
            setStatus('Listening...', 'listening');
            break;
        case 'processing':
            els.aiAvatar.classList.add('active');
            setStatus('Thinking...', 'processing');
            break;
        case 'speaking':
            els.aiAvatar.classList.add('speaking');
            setStatus('RICSA AI is speaking...', 'speaking');
            break;
    }
}

function setStatus(text, className) {
    if (!els.callStatus) return;
    els.callStatus.textContent = text;
    els.callStatus.className = 'call-status-text' + (className ? ' ' + className : '');
}

function addTranscriptBubble(role, text) {
    if (!els.liveTranscript) return;
    const bubble = document.createElement('div');
    bubble.className = `transcript-bubble ${role}`;

    const roleLabel = document.createElement('div');
    roleLabel.className = 'role';
    roleLabel.textContent = role === 'user' ? 'You' : 'RICSA AI';

    const textDiv = document.createElement('div');
    textDiv.textContent = text;  // Safe — no innerHTML

    bubble.appendChild(roleLabel);
    bubble.appendChild(textDiv);
    els.liveTranscript.appendChild(bubble);
    els.liveTranscript.scrollTop = els.liveTranscript.scrollHeight;
}

// ═══════════════════════════════════════════════════════════════════════════
// Timer
// ═══════════════════════════════════════════════════════════════════════════

function startTimer() {
    state.callStartTime = Date.now();
    updateTimer();
    state.timerInterval = setInterval(updateTimer, 1000);
}

function stopTimer() {
    if (state.timerInterval) {
        clearInterval(state.timerInterval);
        state.timerInterval = null;
    }
}

function updateTimer() {
    const elapsed = Math.floor((Date.now() - state.callStartTime) / 1000);
    const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const secs = String(elapsed % 60).padStart(2, '0');
    if (els.callTimer) els.callTimer.textContent = `${mins}:${secs}`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Call History
// ═══════════════════════════════════════════════════════════════════════════

async function fetchCallLogs() {
    try {
        const res = await fetch('/api/call-logs');
        const data = await res.json();
        state.callLogs = data.logs || [];
        renderCallLogs();
    } catch (e) {
        console.warn('[Logs] Failed to fetch:', e);
    }
}

function renderCallLogs() {
    if (!els.callLogList) return;

    if (state.callLogs.length === 0) {
        els.callLogList.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z"/>
                </svg>
                <p>No call history yet</p>
                <p style="font-size:12px; margin-top:4px; color: var(--text-muted);">Start a voice call to see logs here</p>
            </div>
        `;
        return;
    }

    els.callLogList.innerHTML = state.callLogs.map((log, i) => {
        const startDate = new Date(log.start_time);
        const endDate = new Date(log.end_time);
        const duration = Math.floor((endDate - startDate) / 1000);
        const mins = Math.floor(duration / 60);
        const secs = duration % 60;
        const langLabel = log.language === 'ml' ? 'Malayalam' : 'English';

        return `
            <div class="call-log-item" onclick="showCallDetail(${i})">
                <div class="call-log-header">
                    <span class="call-log-id">Call #${state.callLogs.length - i}</span>
                    <span class="call-log-time">${escapeHtml(startDate.toLocaleString())}</span>
                </div>
                <div class="call-log-meta">
                    <span>Duration: ${mins}m ${secs}s</span>
                    <span>Messages: ${log.message_count}</span>
                    <span>${langLabel}</span>
                </div>
            </div>
        `;
    }).join('');
}

function showCallDetail(index) {
    const log = state.callLogs[index];
    if (!log) return;

    els.modalTitle.textContent = `Call #${state.callLogs.length - index} Details`;

    if (!log.transcript || log.transcript.length === 0) {
        els.modalBody.innerHTML = '<p style="color: var(--text-muted); text-align: center;">No transcript available</p>';
    } else {
        els.modalBody.innerHTML = log.transcript.map(item => {
            const safeText = escapeHtml(item.text);
            return `
                <div class="modal-transcript-item">
                    <div class="modal-transcript-avatar ${item.role === 'user' ? 'user-avatar' : 'ai-avatar'}">
                        ${item.role === 'user' ? 'You' : 'AI'}
                    </div>
                    <div class="modal-transcript-text">
                        <div class="name ${item.role === 'user' ? 'user-name' : 'ai-name'}">
                            ${item.role === 'user' ? 'Customer' : 'RICSA AI'}
                        </div>
                        <div class="text">${safeText}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    els.modalOverlay.classList.add('active');
}

function closeModal(event) {
    if (event && event.target !== els.modalOverlay) return;
    els.modalOverlay.classList.remove('active');
}

// ═══════════════════════════════════════════════════════════════════════════
// Sidebar Tabs
// ═══════════════════════════════════════════════════════════════════════════

function switchTab(tabName) {
    $$('.sidebar-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.tab === tabName);
    });
    $$('.tab-panel').forEach(panel => {
        panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// Embed Code
// ═══════════════════════════════════════════════════════════════════════════

function updateEmbedUrl() {
    const baseUrl = `${location.protocol}//${location.host}`;
    if (els.widgetUrl) els.widgetUrl.textContent = baseUrl;
    if (els.embedCode) els.embedCode.innerHTML = `&lt;script src="${escapeHtml(baseUrl)}/widget.js"&gt;&lt;/script&gt;`;
}

function copyEmbedCode() {
    const baseUrl = `${location.protocol}//${location.host}`;
    const code = `<script src="${baseUrl}/widget.js"><\/script>`;
    navigator.clipboard.writeText(code).then(() => {
        const btn = document.querySelector('.copy-btn');
        if (btn) {
            btn.textContent = 'Copied!';
            setTimeout(() => { btn.textContent = 'Copy Embed Code'; }, 2000);
        }
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// Keyboard Shortcuts
// ═══════════════════════════════════════════════════════════════════════════

document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.target.matches('input, textarea')) {
        e.preventDefault();
        if (state.callActive) {
            endCall();
        } else {
            startCall();
        }
    }
    if (e.code === 'KeyM' && state.callActive) {
        toggleMute();
    }
    if (e.code === 'KeyS' && state.callActive && !e.ctrlKey && !e.metaKey) {
        toggleSpeaker();
    }
    if (e.code === 'Escape') {
        closeModal();
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// Initialize
// ═══════════════════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', () => {
    updateEmbedUrl();
    fetchCallLogs();

    // Preload browser voices as fallback
    if (window.speechSynthesis) {
        window.speechSynthesis.getVoices();
    }

    // Initialize speaker button state
    if (els.btnSpeaker) {
        els.btnSpeaker.style.display = 'none';
    }
});
