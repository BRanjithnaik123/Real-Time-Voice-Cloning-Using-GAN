import { useState, useRef } from 'react'
import './App.css'

const API_BASE = 'http://localhost:8000/api'

function App() {
  const [voiceFile, setVoiceFile] = useState(null)
  const [voiceId, setVoiceId] = useState(null)
  const [text, setText] = useState('')
  const [audioUrl, setAudioUrl] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [step, setStep] = useState(0) // 0: upload, 1: text, 2: result
  const [error, setError] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef(null)
  const audioRef = useRef(null)

  const handleFileDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer?.files?.[0] || e.target?.files?.[0]
    if (file) {
      setVoiceFile(file)
      setError(null)
    }
  }

  const uploadVoice = async () => {
    if (!voiceFile) return
    setUploading(true)
    setError(null)
    try {
      const formData = new FormData()
      formData.append('file', voiceFile)
      const res = await fetch(`${API_BASE}/upload-voice`, {
        method: 'POST',
        body: formData,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Upload failed')
      setVoiceId(data.voice_id)
      setStep(1)
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
    }
  }

  const generateSpeech = async () => {
    if (!text.trim() || !voiceId) return
    setGenerating(true)
    setError(null)
    try {
      const res = await fetch(`${API_BASE}/generate-speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice_id: voiceId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Generation failed')
      setAudioUrl(`${API_BASE}/audio/${data.audio_id}`)
      setStep(2)
    } catch (err) {
      setError(err.message)
    } finally {
      setGenerating(false)
    }
  }

  const reset = () => {
    setVoiceFile(null)
    setVoiceId(null)
    setText('')
    setAudioUrl(null)
    setStep(0)
    setError(null)
  }

  return (
    <div className="app">
      {/* Animated Background */}
      <div className="bg-orbs">
        <div className="orb orb-1"></div>
        <div className="orb orb-2"></div>
        <div className="orb orb-3"></div>
      </div>

      {/* Header */}
      <header className="header">
        <div className="logo">
          <span className="logo-icon">🎙️</span>
          <h1>VoiceClone<span className="accent">AI</span></h1>
        </div>
        <p className="subtitle">Real-Time Voice Cloning Using GAN</p>
      </header>

      {/* Pipeline Progress */}
      <div className="pipeline">
        <div className={`pipeline-step ${step >= 0 ? 'active' : ''} ${step > 0 ? 'done' : ''}`}>
          <div className="step-num">1</div>
          <span>Upload Voice</span>
        </div>
        <div className="pipeline-line"></div>
        <div className={`pipeline-step ${step >= 1 ? 'active' : ''} ${step > 1 ? 'done' : ''}`}>
          <div className="step-num">2</div>
          <span>Enter Text</span>
        </div>
        <div className="pipeline-line"></div>
        <div className={`pipeline-step ${step >= 2 ? 'active' : ''}`}>
          <div className="step-num">3</div>
          <span>Get Audio</span>
        </div>
      </div>

      {/* Main Card */}
      <main className="main-card">

        {/* Error Banner */}
        {error && (
          <div className="error-banner">
            <span>⚠️</span> {error}
            <button onClick={() => setError(null)} className="error-close">×</button>
          </div>
        )}

        {/* Step 0: Upload Voice */}
        {step === 0 && (
          <div className="step-content fade-in">
            <h2>Upload Voice Sample</h2>
            <p className="step-desc">Upload a short audio clip (WAV, MP3, FLAC) of the voice you want to clone.</p>

            <div
              className={`drop-zone ${dragOver ? 'drag-over' : ''} ${voiceFile ? 'has-file' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleFileDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleFileDrop}
                hidden
              />
              {voiceFile ? (
                <div className="file-preview">
                  <div className="file-icon">🎵</div>
                  <div className="file-name">{voiceFile.name}</div>
                  <div className="file-size">{(voiceFile.size / 1024).toFixed(1)} KB</div>
                </div>
              ) : (
                <>
                  <div className="drop-icon">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                  </div>
                  <p className="drop-text">Drag & drop audio file here</p>
                  <p className="drop-hint">or click to browse</p>
                </>
              )}
            </div>

            <button
              className={`btn btn-primary ${!voiceFile ? 'btn-disabled' : ''}`}
              onClick={uploadVoice}
              disabled={!voiceFile || uploading}
            >
              {uploading ? (
                <><span className="spinner"></span> Processing Voice...</>
              ) : (
                <>🔊 Analyze Voice</>
              )}
            </button>
          </div>
        )}

        {/* Step 1: Enter Text */}
        {step === 1 && (
          <div className="step-content fade-in">
            <h2>Enter Text to Speak</h2>
            <p className="step-desc">Type the text you want spoken in the cloned voice.</p>

            <div className="voice-badge">
              <span className="badge-icon">✅</span>
              <span>Voice profile created successfully</span>
            </div>

            <div className="text-area-wrapper">
              <textarea
                className="text-input"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type your text here... (e.g., Hello, this is a cloned voice speaking)"
                rows={4}
                maxLength={500}
              />
              <div className="char-count">{text.length}/500</div>
            </div>

            <div className="btn-group">
              <button className="btn btn-secondary" onClick={() => setStep(0)}>
                ← Back
              </button>
              <button
                className={`btn btn-primary ${!text.trim() ? 'btn-disabled' : ''}`}
                onClick={generateSpeech}
                disabled={!text.trim() || generating}
              >
                {generating ? (
                  <><span className="spinner"></span> Generating Speech...</>
                ) : (
                  <>🎤 Generate Speech</>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Result */}
        {step === 2 && (
          <div className="step-content fade-in">
            <h2>Your Cloned Voice is Ready! 🎉</h2>
            <p className="step-desc">Listen to the generated speech below.</p>

            <div className="audio-card">
              <div className="audio-visual">
                <div className="wave-bars">
                  {Array.from({ length: 40 }).map((_, i) => (
                    <div key={i} className="wave-bar" style={{ animationDelay: `${i * 0.05}s` }}></div>
                  ))}
                </div>
              </div>
              <audio ref={audioRef} controls src={audioUrl} className="audio-player">
                Your browser does not support audio playback.
              </audio>
            </div>

            <div className="result-text">
              <strong>Text:</strong> "{text}"
            </div>

            <div className="btn-group">
              <button className="btn btn-secondary" onClick={() => setStep(1)}>
                ← New Text
              </button>
              <a href={audioUrl} download className="btn btn-primary">
                ⬇️ Download Audio
              </a>
              <button className="btn btn-outline" onClick={reset}>
                🔄 Start Over
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="footer">
        <p>Real-Time Voice Cloning &bull; Speaker Encoder → Synthesizer → Vocoder</p>
      </footer>
    </div>
  )
}

export default App
