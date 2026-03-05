"""
Real-Time Voice Cloning - FastAPI Backend
==========================================
Provides REST API endpoints for:
  POST /api/upload-voice     - Upload voice sample, get speaker embedding
  POST /api/generate-speech  - Generate speech from text + embedding
  GET  /api/audio/{audio_id} - Download generated audio file
  GET  /api/health           - Health check
"""

import os
import sys
import uuid
import traceback
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

# ---------------------------------------------------------------------------
# Make sure the project root is on sys.path so we can import encoder / synthesizer / vocoder
# ---------------------------------------------------------------------------
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# ---------------------------------------------------------------------------
# App Configuration
# ---------------------------------------------------------------------------
UPLOAD_DIR = PROJECT_ROOT / "backend" / "uploads"
OUTPUT_DIR = PROJECT_ROOT / "backend" / "outputs"
MODELS_DIR = PROJECT_ROOT / "saved_models" / "default"

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------------------------
app = FastAPI(
    title="Real-Time Voice Cloning API",
    description="Clone any voice with a short audio sample and generate speech from text.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------
class GenerateSpeechRequest(BaseModel):
    text: str
    voice_id: str

class HealthResponse(BaseModel):
    status: str
    encoder_loaded: bool
    synthesizer_loaded: bool
    vocoder_loaded: bool

# ---------------------------------------------------------------------------
# In-memory stores
# ---------------------------------------------------------------------------
embeddings_store: dict = {}   # voice_id -> np.ndarray

# ---------------------------------------------------------------------------
# ML Model Loading (lazy)
# ---------------------------------------------------------------------------
_models_loaded = False
_synthesizer_instance = None


def _ensure_models():
    """Load all three models into memory on first request."""
    global _models_loaded, _synthesizer_instance

    if _models_loaded:
        return

    from utils.default_models import ensure_default_models
    from encoder import inference as encoder
    from synthesizer.inference import Synthesizer
    from vocoder import inference as vocoder

    print("[Backend] Downloading / verifying pretrained models...")
    ensure_default_models(PROJECT_ROOT / "saved_models")

    enc_path = MODELS_DIR / "encoder.pt"
    syn_path = MODELS_DIR / "synthesizer.pt"
    voc_path = MODELS_DIR / "vocoder.pt"

    if not encoder.is_loaded():
        print("[Backend] Loading Speaker Encoder...")
        encoder.load_model(enc_path)

    print("[Backend] Loading Synthesizer...")
    _synthesizer_instance = Synthesizer(syn_path)

    if not vocoder.is_loaded():
        print("[Backend] Loading Vocoder...")
        vocoder.load_model(voc_path)

    _models_loaded = True
    print("[Backend] All models loaded successfully!")


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.get("/api/health", response_model=HealthResponse)
async def health_check():
    """Health check endpoint."""
    from encoder import inference as encoder
    from vocoder import inference as vocoder

    return HealthResponse(
        status="ok",
        encoder_loaded=encoder.is_loaded(),
        synthesizer_loaded=_synthesizer_instance is not None,
        vocoder_loaded=vocoder.is_loaded(),
    )


@app.post("/api/upload-voice")
async def upload_voice(file: UploadFile = File(...)):
    """
    Upload a voice sample (.wav, .mp3, .flac, .m4a) and compute speaker embedding.
    Returns a voice_id that can be used for speech generation.
    """
    try:
        _ensure_models()

        from encoder import inference as encoder

        # Save uploaded file
        voice_id = str(uuid.uuid4())
        ext = Path(file.filename).suffix or ".wav"
        save_path = UPLOAD_DIR / f"{voice_id}{ext}"

        contents = await file.read()
        with open(save_path, "wb") as f:
            f.write(contents)

        # Compute speaker embedding
        preprocessed_wav = encoder.preprocess_wav(save_path)
        embedding = encoder.embed_utterance(preprocessed_wav)

        # Store embedding
        embeddings_store[voice_id] = embedding

        return JSONResponse(content={
            "success": True,
            "voice_id": voice_id,
            "message": "Voice sample processed successfully. Speaker embedding created.",
            "embedding_shape": list(embedding.shape),
        })

    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error processing voice: {str(e)}")


@app.post("/api/generate-speech")
async def generate_speech(request: GenerateSpeechRequest):
    """
    Generate speech audio from text using a previously uploaded voice embedding.
    """
    try:
        _ensure_models()

        from encoder import inference as encoder
        from synthesizer.inference import Synthesizer
        from vocoder import inference as vocoder
        import numpy as np
        import soundfile as sf

        voice_id = request.voice_id
        text = request.text.strip()

        if not text:
            raise HTTPException(status_code=400, detail="Text cannot be empty.")

        if voice_id not in embeddings_store:
            raise HTTPException(status_code=404, detail=f"Voice ID '{voice_id}' not found. Upload a voice sample first.")

        embedding = embeddings_store[voice_id]

        # Step 1: Synthesize mel spectrogram
        print(f"[Backend] Synthesizing mel spectrogram for: '{text[:50]}...'")
        specs = _synthesizer_instance.synthesize_spectrograms([text], [embedding])
        spec = specs[0]

        # Step 2: Generate waveform with vocoder
        print("[Backend] Generating waveform with vocoder...")
        generated_wav = vocoder.infer_waveform(spec)

        # Step 3: Post-processing
        generated_wav = np.pad(generated_wav, (0, _synthesizer_instance.sample_rate), mode="constant")
        generated_wav = encoder.preprocess_wav(generated_wav)
        generated_wav = generated_wav / (np.abs(generated_wav).max() + 1e-7) * 0.97

        # Step 4: Save audio file
        audio_id = str(uuid.uuid4())
        output_path = OUTPUT_DIR / f"{audio_id}.wav"
        sf.write(str(output_path), generated_wav.astype(np.float32), _synthesizer_instance.sample_rate)

        print(f"[Backend] Audio saved: {output_path}")

        return JSONResponse(content={
            "success": True,
            "audio_id": audio_id,
            "message": "Speech generated successfully.",
            "audio_url": f"/api/audio/{audio_id}",
        })

    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error generating speech: {str(e)}")


@app.get("/api/audio/{audio_id}")
async def get_audio(audio_id: str):
    """Serve a generated audio file."""
    audio_path = OUTPUT_DIR / f"{audio_id}.wav"
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="Audio file not found.")
    return FileResponse(
        path=str(audio_path),
        media_type="audio/wav",
        filename=f"cloned_voice_{audio_id}.wav",
    )


# ---------------------------------------------------------------------------
# Run server
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import uvicorn
    print("=" * 60)
    print("  Real-Time Voice Cloning API Server")
    print("  http://localhost:8000/docs   (Swagger UI)")
    print("=" * 60)
    uvicorn.run(app, host="0.0.0.0", port=8000)
