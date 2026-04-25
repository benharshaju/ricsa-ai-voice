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

    // Try to resume AudioContext on user interaction
    if (state.speakerOn && state.audioContext && state.audioContext.state === 'suspended') {
        state.audioContext.resume().catch(console.error);
    }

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
// Call Management
// ═══════════════════════════════════════════════════════════════════════════

async function startCall() {
    if (state.callActive) return;

    try {
        // 1. Request Microphone
        state.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        
        // 2. Initialize Audio for Visualization
        initAudioVisualization(state.mediaStream);

        // 3. Initialize STT
        if (!initSpeechRecognition()) {
            throw new Error('Speech recognition not supported');
        }

        // 4. Initialize WebSocket
        state.sessionId = 'call_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
        initWebSocket(state.sessionId);

        // 5. Update UI
        state.callActive = true;
        state.callStartTime = new Date();
        setCallState('active');
        setStatus('Connecting...', 'connecting');
        startTimer();
        
        // 6. Audio Unlock - Resume AudioContext on this user click
        if (state.audioContext && state.audioContext.state === 'suspended') {
            await state.audioContext.resume().catch(console.error);
        }

    } catch (err) {
        console.error('[Call] Failed to start:', err);
        alert('Could not start call: ' + err.message);
        endCall();
    }
}

function endCall() {
    if (!state.callActive) return;

    // 1. Close WebSocket
    if (state.ws) {
        state.ws.send(JSON.stringify({ type: 'end_call' }));
        state.ws.close();
        state.ws = null;
    }

    // 2. Stop STT
    stopListening();
    if (state.recognition) {
        state.recognition.onend = null;
        state.recognition.stop();
        state.recognition = null;
    }

    // 3. Stop Audio
    if (state.mediaStream) {
        state.mediaStream.getTracks().forEach(track => track.stop());
        state.mediaStream = null;
    }
    TTSUtils.stop();
    
    // 4. Stop Visualization
    if (state.animationFrame) {
        cancelAnimationFrame(state.animationFrame);
        state.animationFrame = null;
    }

    // 5. Update UI
    state.callActive = false;
    state.isSpeaking = false;
    state.isListening = false;
    stopTimer();
    setCallState('idle');
    setStatus('Call ended', '');
    
    // 6. Save Log
    saveCallLog();
}

function setCallState(mode) {
    const container = $('.call-container');
    container.classList.remove('state-idle', 'state-active', 'state-listening', 'state-speaking', 'state-connecting');
    container.classList.add(`state-${mode}`);
    
    if (mode === 'idle') {
        els.btnStart.style.display = 'flex';
        els.btnEnd.style.display = 'none';
        els.btnMute.style.display = 'none';
        els.btnSpeaker.style.display = 'none';
        els.aiAvatar.classList.remove('pulse');
        els.voiceRings.classList.remove('active');
    } else {
        els.btnStart.style.display = 'none';
        els.btnEnd.style.display = 'flex';
        els.btnMute.style.display = 'flex';
        els.btnSpeaker.style.display = 'flex';
        
        if (mode === 'speaking') {
            els.aiAvatar.classList.add('pulse');
            els.voiceRings.classList.add('active');
        } else {
            els.aiAvatar.classList.remove('pulse');
            els.voiceRings.classList.remove('active');
        }
    }
}

function setStatus(text, mode) {
    els.callStatus.textContent = text;
    els.callStatus.className = 'call-status ' + (mode || '');
}

// ═══════════════════════════════════════════════════════════════════════════
// WebSocket
// ═══════════════════════════════════════════════════════════════════════════

function initWebSocket(sessionId) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/voice/${sessionId}`;
    
    console.log('[WS] Connecting to:', wsUrl);
    state.ws = new WebSocket(wsUrl);
    state.ws.binaryType = 'arraybuffer';

    state.ws.onopen = () => {
        console.log('[WS] Connected');
        setStatus('Ready', 'listening');
    };

    state.ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
            handleAudioData(event.data);
        } else {
            try {
                const data = JSON.parse(event.data);
                handleJsonMessage(data);
            } catch (e) {
                console.warn('[WS] Failed to parse message:', event.data);
            }
        }
    };

    state.ws.onclose = () => {
        console.log('[WS] Disconnected');
        if (state.callActive) {
            setStatus('Connection lost', 'error');
            setTimeout(endCall, 2000);
        }
    };

    state.ws.onerror = (err) => {
        console.error('[WS] Error:', err);
        setStatus('Connection error', 'error');
    };
}

function handleJsonMessage(data) {
    switch (data.type) {
        case 'welcome':
            console.log('[WS] Welcome:', data.message);
            setStatus('RICSA AI is ready', 'listening');
            startListening();
            break;
        
        case 'user_transcript':
            addTranscript('user', data.text);
            setStatus('Processing...', 'connecting');
            state.isProcessing = true;
            break;

        case 'ai_response':
            addTranscript('ai', data.text);
            state.isProcessing = false;
            if (!data.has_audio) {
                // If no binary audio follows, resume listening
                setTimeout(() => {
                    if (state.callActive && !state.isSpeaking) {
                        setCallState('listening');
                        setStatus('Listening...', 'listening');
                        startListening();
                    }
                }, 1000);
            }
            break;

        case 'error':
            console.error('[WS] AI Error:', data.message);
            setStatus('AI Error', 'error');
            state.isProcessing = false;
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

    // Ensure AudioContext is resumed before playback
    if (state.audioContext && state.audioContext.state === 'suspended') {
        state.audioContext.resume().catch(console.error);
    }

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
    try {
        state.recognition.stop();
    } catch (e) {}
    
    setTimeout(() => {
        if (state.callActive && !state.isSpeaking) {
            try {
                state.recognition.start();
            } catch (e) {
                state.recognitionRestarting = false;
            }
        } else {
            state.recognitionRestarting = false;
        }
    }, 300);
}

function startListening() {
    if (!state.recognition || state.isListening || state.muted || state.isSpeaking) return;
    try {
        state.recognition.start();
    } catch (e) {
        console.warn('[STT] Start failed:', e);
    }
}

function stopListening() {
    if (!state.recognition || !state.isListening) return;
    try {
        state.recognition.stop();
    } catch (e) {}
}

function sendTranscript(text) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    
    console.log('[WS] Sending transcript:', text);
    state.ws.send(JSON.stringify({
        type: 'transcript',
        text: text,
        language: state.language
    }));
}

// ═══════════════════════════════════════════════════════════════════════════
// Audio Visualization
// ═══════════════════════════════════════════════════════════════════════════

function initAudioVisualization(stream) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    state.audioContext = new AudioContext();
    state.analyser = state.audioContext.createAnalyser();
    state.microphone = state.audioContext.createMediaStreamSource(stream);
    state.microphone.connect(state.analyser);
    
    state.analyser.fftSize = 256;
    const bufferLength = state.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    
    const canvas = els.waveformCanvas;
    const ctx = canvas.getContext('2d');
    
    function draw() {
        if (!state.callActive) return;
        state.animationFrame = requestAnimationFrame(draw);
        
        state.analyser.getByteFrequencyData(dataArray);
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        const barWidth = (canvas.width / bufferLength) * 2.5;
        let barHeight;
        let x = 0;
        
        for (let i = 0; i < bufferLength; i++) {
            barHeight = dataArray[i] / 2;
            
            const r = 46;
            const g = 213;
            const b = 115;
            
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${barHeight / 100})`;
            ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight);
            
            x += barWidth + 1;
        }
    }
    
    draw();
}

// ═══════════════════════════════════════════════════════════════════════════
// UI Helpers
// ═══════════════════════════════════════════════════════════════════════════

function addTranscript(role, text) {
    const item = document.createElement('div');
    item.className = `transcript-item ${role}`;
    item.innerHTML = `
        <div class="transcript-bubble">
            ${escapeHtml(text)}
        </div>
    `;
    els.liveTranscript.appendChild(item);
    els.liveTranscript.scrollTop = els.liveTranscript.scrollHeight;
}

function startTimer() {
    let seconds = 0;
    els.callTimer.textContent = '00:00';
    state.timerInterval = setInterval(() => {
        seconds++;
        const mins = Math.floor(seconds / 60).toString().padStart(2, '0');
        const secs = (seconds % 60).toString().padStart(2, '0');
        els.callTimer.textContent = `${mins}:${secs}`;
    }, 1000);
}

function stopTimer() {
    if (state.timerInterval) {
        clearInterval(state.timerInterval);
        state.timerInterval = null;
    }
}

function saveCallLog() {
    const duration = els.callTimer.textContent;
    const log = {
        id: state.sessionId,
        timestamp: new Date().toLocaleString(),
        duration: duration,
        language: state.language === 'en' ? 'English' : 'Malayalam',
        messages: els.liveTranscript.querySelectorAll('.transcript-item').length
    };
    
    state.callLogs.unshift(log);
    if (state.callLogs.length > 10) state.callLogs.pop();
    
    updateCallLogUI();
}

function updateCallLogUI() {
    els.callLogList.innerHTML = '';
    state.callLogs.forEach(log => {
        const item = document.createElement('div');
        item.className = 'log-item';
        item.innerHTML = `
            <div class="log-info">
                <div class="log-title">Call #${log.id.split('_').pop()}</div>
                <div class="log-time">${log.timestamp}</div>
            </div>
            <div class="log-meta">
                <span>Duration: ${log.duration}</span>
                <span>Messages: ${log.messages}</span>
                <span>${log.language}</span>
            </div>
        `;
        els.callLogList.appendChild(item);
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// Initialization
// ═══════════════════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', () => {
    // Event Listeners
    els.btnStart.addEventListener('click', startCall);
    els.btnEnd.addEventListener('click', endCall);
    
    els.btnMute.addEventListener('click', () => {
        state.muted = !state.muted;
        els.btnMute.classList.toggle('muted', state.muted);
        if (state.muted) {
            stopListening();
            setStatus('Muted', 'muted');
        } else {
            startListening();
            setStatus('Listening...', 'listening');
        }
    });

    els.btnSpeaker.addEventListener('click', toggleSpeaker);

    $$('.lang-btn').forEach(btn => {
        btn.addEventListener('click', () => setLanguage(btn.dataset.lang));
    });

    // Tab switching
    $$('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('.tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const target = btn.dataset.tab;
            $$('.tab-content').forEach(content => {
                content.classList.toggle('active', content.id === target + 'Tab');
            });
        });
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && !state.callActive) {
            e.preventDefault();
            startCall();
        } else if (e.code === 'KeyM') {
            els.btnMute.click();
        } else if (e.code === 'KeyS') {
            els.btnSpeaker.click();
        }
    });

    // Initialize UI
    setCallState('idle');
    updateCallLogUI();
});
