/**
 * RICSA AI — Advanced TTS Utilities
 * 
 * Primary: Server-side Edge TTS (Microsoft Neural Voices)
 *   - Malayalam: ml-IN-SobhanaNeural (natural Keralite female voice)
 *   - English:  en-IN-NeerjaExpressiveNeural (expressive Indian female voice)
 * 
 * Fallback: Browser SpeechSynthesis API
 */

const TTSUtils = (() => {
    // State
    let _currentAudio = null;
    let _currentObjectURL = null;
    let _isPlaying = false;
    let _audioEnabled = true;  // Speaker toggle state

    // ─── Audio Enable/Disable ─────────────────────────────────────────────

    function setAudioEnabled(enabled) {
        _audioEnabled = enabled;
        if (!enabled) {
            stop();
        }
    }

    function isAudioEnabled() {
        return _audioEnabled;
    }

    // ─── Server-side Edge TTS ──────────────────────────────────────────────

    /**
     * Generate speech via the backend /api/tts endpoint (Edge TTS Neural)
     * Returns an audio Blob
     */
    async function generateServerTTS(text, language = 'en') {
        const response = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, language }),
        });

        if (!response.ok) {
            throw new Error(`TTS API error: ${response.status}`);
        }

        return await response.blob();
    }

    /**
     * Safely clean up an object URL
     */
    function _revokeCurrentURL() {
        if (_currentObjectURL) {
            try { URL.revokeObjectURL(_currentObjectURL); } catch (e) { /* ignore */ }
            _currentObjectURL = null;
        }
    }

    /**
     * Play audio blob through an Audio element
     */
    function playAudioBlob(blob, options = {}) {
        return new Promise((resolve, reject) => {
            if (!_audioEnabled) {
                // Audio disabled — skip playback but still call onend
                if (options.onend) options.onend();
                resolve();
                return;
            }

            // Clean up any previous audio
            _cleanupAudio();

            const url = URL.createObjectURL(blob);
            _currentObjectURL = url;
            const audio = new Audio(url);
            _currentAudio = audio;

            // Set properties for better mobile compatibility
            audio.preload = 'auto';
            audio.volume = 1.0;

            audio.onplay = () => {
                _isPlaying = true;
                if (options.onstart) options.onstart();
            };

            audio.onended = () => {
                _isPlaying = false;
                _cleanupAudio();
                if (options.onend) options.onend();
                resolve();
            };

            audio.onerror = (e) => {
                console.warn('[TTS] Audio element error:', e);
                _isPlaying = false;
                _cleanupAudio();
                if (options.onerror) options.onerror(e);
                reject(e);
            };

            // Handle autoplay policy
            const playPromise = audio.play();
            if (playPromise !== undefined) {
                playPromise.catch(err => {
                    console.warn('[TTS] Autoplay blocked:', err.message);
                    _isPlaying = false;
                    _cleanupAudio();
                    if (options.onerror) options.onerror(err);
                    reject(err);
                });
            }
        });
    }

    /**
     * Internal cleanup helper
     */
    function _cleanupAudio() {
        if (_currentAudio) {
            try {
                _currentAudio.pause();
                _currentAudio.removeAttribute('src');
                _currentAudio.load();
            } catch (e) { /* ignore */ }
            _currentAudio = null;
        }
        _revokeCurrentURL();
    }

    /**
     * Play audio from raw bytes (ArrayBuffer) received via WebSocket
     */
    function playAudioBytes(arrayBuffer, options = {}) {
        const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
        return playAudioBlob(blob, options);
    }

    // ─── Browser SpeechSynthesis Fallback ──────────────────────────────────

    /**
     * Find the best available Indian female voice from browser
     */
    function findBestIndianFemaleVoice(language = 'en') {
        const voices = window.speechSynthesis.getVoices();
        if (!voices || voices.length === 0) return null;

        const searchLangs = language === 'ml'
            ? ['ml-IN', 'ml', 'hi-IN', 'hi', 'en-IN', 'en']
            : ['en-IN', 'en-GB', 'en-US', 'en'];

        for (const lang of searchLangs) {
            // Female voices first
            let voice = voices.find(v =>
                v.lang.startsWith(lang) &&
                (v.name.toLowerCase().includes('female') ||
                 v.name.toLowerCase().includes('woman') ||
                 v.name.toLowerCase().includes('neerja') ||
                 v.name.toLowerCase().includes('sobhana'))
            );
            if (voice) return voice;

            // Non-male voices
            voice = voices.find(v =>
                v.lang.startsWith(lang) &&
                !v.name.toLowerCase().includes('male') &&
                !v.name.toLowerCase().includes('man')
            );
            if (voice) return voice;

            // Any voice for the language
            voice = voices.find(v => v.lang.startsWith(lang));
            if (voice) return voice;
        }

        return voices[0];
    }

    /**
     * Speak using browser SpeechSynthesis API (fallback)
     */
    function speakWithBrowserAPI(text, language = 'en', options = {}) {
        return new Promise((resolve, reject) => {
            if (!_audioEnabled) {
                if (options.onend) options.onend();
                resolve();
                return;
            }

            window.speechSynthesis.cancel();

            const utterance = new SpeechSynthesisUtterance(text);
            const voice = findBestIndianFemaleVoice(language);
            if (voice) utterance.voice = voice;

            utterance.lang = language === 'ml' ? 'ml-IN' : 'en-IN';
            utterance.rate = language === 'ml' ? 0.9 : 0.95;
            utterance.pitch = language === 'ml' ? 1.15 : 1.1;
            utterance.volume = 1.0;

            utterance.onstart = () => {
                _isPlaying = true;
                if (options.onstart) options.onstart();
            };

            utterance.onend = () => {
                _isPlaying = false;
                if (options.onend) options.onend();
                resolve();
            };

            utterance.onerror = (event) => {
                _isPlaying = false;
                if (options.onerror) options.onerror(event);
                reject(event.error || 'SpeechSynthesis error');
            };

            window.speechSynthesis.speak(utterance);

            // Chrome bug: long utterances get stuck. Workaround: resume periodically
            const resumeInterval = setInterval(() => {
                if (!window.speechSynthesis.speaking) {
                    clearInterval(resumeInterval);
                } else {
                    window.speechSynthesis.resume();
                }
            }, 5000);

            utterance.onend = () => {
                clearInterval(resumeInterval);
                _isPlaying = false;
                if (options.onend) options.onend();
                resolve();
            };
        });
    }

    // ─── Main TTS Function ─────────────────────────────────────────────────

    /**
     * Speak text using Edge TTS (server) with browser fallback
     * @param {string} text - Text to speak
     * @param {string} language - 'en' or 'ml'
     * @param {object} options - Callbacks: onstart, onend, onerror
     * @returns {Promise}
     */
    async function speak(text, language = 'en', options = {}) {
        if (!text || text.trim().length === 0) {
            if (options.onend) options.onend();
            return;
        }

        if (!_audioEnabled) {
            if (options.onend) options.onend();
            return;
        }

        // Stop any current playback
        stop();

        try {
            // Primary: Server-side Edge TTS (high-quality neural voice)
            console.log(`[TTS] Using Edge TTS Neural (${language === 'ml' ? 'ml-IN-SobhanaNeural' : 'en-IN-NeerjaExpressiveNeural'})`);
            const audioBlob = await generateServerTTS(text, language);

            if (audioBlob && audioBlob.size > 100) {
                await playAudioBlob(audioBlob, options);
                return;
            }

            throw new Error('Empty or too small audio response');
        } catch (err) {
            console.warn('[TTS] Edge TTS failed, falling back to browser:', err.message);

            // Fallback: Browser SpeechSynthesis
            try {
                await speakWithBrowserAPI(text, language, options);
            } catch (fallbackErr) {
                console.error('[TTS] All TTS methods failed:', fallbackErr);
                _isPlaying = false;
                // Still call onend so the call flow continues
                if (options.onend) options.onend();
            }
        }
    }

    /**
     * Stop current speech/audio playback
     */
    function stop() {
        _isPlaying = false;
        _cleanupAudio();

        // Stop browser SpeechSynthesis
        try {
            window.speechSynthesis.cancel();
        } catch (e) { /* ignore */ }
    }

    /**
     * Check if currently speaking/playing
     */
    function isSpeaking() {
        return _isPlaying || window.speechSynthesis.speaking;
    }

    /**
     * Get available voices for debugging
     */
    function getAvailableVoices() {
        return window.speechSynthesis.getVoices().map(v => ({
            name: v.name,
            lang: v.lang,
            localService: v.localService,
        }));
    }

    // ─── Public API ────────────────────────────────────────────────────────

    return {
        speak,
        stop,
        isSpeaking,
        playAudioBytes,
        playAudioBlob,
        generateServerTTS,
        speakWithBrowserAPI,
        findBestIndianFemaleVoice,
        getAvailableVoices,
        setAudioEnabled,
        isAudioEnabled,
    };
})();

// Preload browser voices
if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = () => {
        const voices = TTSUtils.getAvailableVoices();
        console.log('[TTS] Browser voices available:', voices.length);
    };
    window.speechSynthesis.getVoices();
}
