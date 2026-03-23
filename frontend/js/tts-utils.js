/**
 * Advanced TTS Utilities for RICSA AI
 * - Indian female voice detection and selection
 * - Google Translate TTS fallback for Malayalam
 * - Natural voice parameters (pitch, rate, volume)
 */

const TTSUtils = (() => {
    // ─── Voice Detection ────────────────────────────────────────────────────

    /**
     * Find the best available Indian female voice
     * Priority: Malayalam > Hindi > Indian English > English
     */
    function findBestIndianFemaleVoice(language = 'en') {
        const voices = window.speechSynthesis.getVoices();
        
        if (!voices || voices.length === 0) {
            console.warn('[TTS] No voices available');
            return null;
        }

        // Language-specific voice search
        let searchLangs = [];
        if (language === 'ml') {
            searchLangs = ['ml-IN', 'ml', 'hi-IN', 'hi', 'en-IN', 'en'];
        } else {
            searchLangs = ['en-IN', 'en-GB', 'en-US', 'en'];
        }

        // Try to find female voice
        for (const lang of searchLangs) {
            // First priority: explicitly female voices
            let voice = voices.find(v => 
                v.lang.startsWith(lang) && 
                (v.name.toLowerCase().includes('female') || 
                 v.name.toLowerCase().includes('woman') ||
                 v.name.toLowerCase().includes('girl') ||
                 v.name.toLowerCase().includes('female'))
            );
            if (voice) return voice;

            // Second priority: voices without "male" in name
            voice = voices.find(v => 
                v.lang.startsWith(lang) && 
                !v.name.toLowerCase().includes('male') &&
                !v.name.toLowerCase().includes('man') &&
                !v.name.toLowerCase().includes('boy')
            );
            if (voice) return voice;

            // Third priority: any voice for the language
            voice = voices.find(v => v.lang.startsWith(lang));
            if (voice) return voice;
        }

        // Fallback to first available voice
        return voices[0];
    }

    /**
     * Get all available voices for debugging/selection
     */
    function getAvailableVoices() {
        const voices = window.speechSynthesis.getVoices();
        return voices.map(v => ({
            name: v.name,
            lang: v.lang,
            localService: v.localService,
            default: v.default,
        }));
    }

    // ─── Google Translate TTS Fallback ─────────────────────────────────────

    /**
     * Use Google Translate TTS as fallback for Malayalam
     * This provides more natural Indian female voice for Malayalam
     */
    function playGoogleTranslateTTS(text, language = 'ml') {
        return new Promise((resolve, reject) => {
            try {
                // Encode text for Google Translate
                const encodedText = encodeURIComponent(text);
                
                // Google Translate TTS URL
                const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${language}&client=tw-ob&q=${encodedText}`;
                
                // Create audio element
                const audio = new Audio();
                audio.src = ttsUrl;
                audio.crossOrigin = 'anonymous';
                
                audio.onended = () => {
                    resolve();
                };
                
                audio.onerror = (err) => {
                    console.warn('[Google TTS] Error:', err);
                    reject(err);
                };
                
                // Play with slight delay to ensure loading
                setTimeout(() => {
                    audio.play().catch(err => {
                        console.warn('[Google TTS] Play error:', err);
                        reject(err);
                    });
                }, 100);

            } catch (err) {
                console.error('[Google TTS] Error:', err);
                reject(err);
            }
        });
    }

    // ─── Main TTS Function ─────────────────────────────────────────────────

    /**
     * Speak text with intelligent voice selection and fallback
     * @param {string} text - Text to speak
     * @param {string} language - 'en' or 'ml'
     * @param {object} options - Additional options
     * @returns {Promise}
     */
    function speak(text, language = 'en', options = {}) {
        return new Promise((resolve, reject) => {
            if (!text || text.trim().length === 0) {
                resolve();
                return;
            }

            // Cancel any ongoing speech
            window.speechSynthesis.cancel();

            // For Malayalam, try Google Translate first (better quality)
            if (language === 'ml') {
                playGoogleTranslateTTS(text, 'ml')
                    .then(() => resolve())
                    .catch((err) => {
                        console.log('[TTS] Google Translate failed, falling back to browser SpeechSynthesis');
                        speakWithBrowserAPI(text, language, options)
                            .then(() => resolve())
                            .catch(() => reject(err));
                    });
                return;
            }

            // For English, use browser SpeechSynthesis
            speakWithBrowserAPI(text, language, options)
                .then(() => resolve())
                .catch((err) => reject(err));
        });
    }

    /**
     * Speak using browser SpeechSynthesis API
     */
    function speakWithBrowserAPI(text, language = 'en', options = {}) {
        return new Promise((resolve, reject) => {
            const utterance = new SpeechSynthesisUtterance(text);

            // Find best voice
            const voice = findBestIndianFemaleVoice(language);
            if (voice) {
                utterance.voice = voice;
            }

            // Set language
            utterance.lang = language === 'ml' ? 'ml-IN' : 'en-US';

            // Natural voice parameters
            // For Indian female voice: slightly higher pitch, moderate rate
            utterance.rate = options.rate || (language === 'ml' ? 0.9 : 0.95);  // Slightly slower for clarity
            utterance.pitch = options.pitch || (language === 'ml' ? 1.2 : 1.1);  // Slightly higher pitch for female voice
            utterance.volume = options.volume || 1.0;

            utterance.onstart = () => {
                if (options.onstart) options.onstart();
            };

            utterance.onend = () => {
                resolve();
                if (options.onend) options.onend();
            };

            utterance.onerror = (event) => {
                console.error('[SpeechSynthesis] Error:', event.error);
                reject(event.error);
                if (options.onerror) options.onerror(event);
            };

            utterance.onpause = () => {
                if (options.onpause) options.onpause();
            };

            utterance.onresume = () => {
                if (options.onresume) options.onresume();
            };

            // Speak
            window.speechSynthesis.speak(utterance);
        });
    }

    /**
     * Stop current speech
     */
    function stop() {
        try {
            window.speechSynthesis.cancel();
        } catch (e) {
            console.warn('[TTS] Error stopping speech:', e);
        }
    }

    /**
     * Pause current speech
     */
    function pause() {
        try {
            window.speechSynthesis.pause();
        } catch (e) {
            console.warn('[TTS] Error pausing speech:', e);
        }
    }

    /**
     * Resume paused speech
     */
    function resume() {
        try {
            window.speechSynthesis.resume();
        } catch (e) {
            console.warn('[TTS] Error resuming speech:', e);
        }
    }

    /**
     * Check if currently speaking
     */
    function isSpeaking() {
        return window.speechSynthesis.speaking;
    }

    // ─── Public API ────────────────────────────────────────────────────────

    return {
        speak,
        stop,
        pause,
        resume,
        isSpeaking,
        findBestIndianFemaleVoice,
        getAvailableVoices,
        playGoogleTranslateTTS,
        speakWithBrowserAPI,
    };
})();

// Preload voices when page loads
if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = () => {
        const voices = TTSUtils.getAvailableVoices();
        console.log('[TTS] Available voices:', voices.length);
    };
    // Initial load
    window.speechSynthesis.getVoices();
}
