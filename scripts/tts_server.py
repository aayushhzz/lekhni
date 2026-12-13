#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["edge-tts>=6.1.0"]
# ///
"""Zero-key studio neural TTS HTTP server for Lekhni using edge-tts."""

from __future__ import annotations

import asyncio
from collections import OrderedDict
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import re
import sys
import threading
from typing import Any, Callable
from urllib.parse import urlparse
from urllib.request import Request, urlopen

try:
    import edge_tts  # type: ignore[import-not-found]
except ImportError:
    edge_tts = None  # type: ignore[assignment]

try:
    from kokoro_onnx import Kokoro  # type: ignore[import-not-found]
    import soundfile as sf  # type: ignore[import-not-found]
except ImportError:
    Kokoro = None  # type: ignore[assignment]
    sf = None  # type: ignore[assignment]

DEFAULT_HOST = "0.0.0.0"
DEFAULT_PORT = 5055
MAX_CACHE_CLIPS = 128
MAX_REQUEST_BYTES = 64 * 1024

VOICE_HI = "hi-IN-SwaraNeural"
VOICE_EN = "en-IN-NeerjaExpressiveNeural"
KOKORO_VOICE_HI = "hf_alpha"
KOKORO_VOICE_EN = "af_heart"

KOKORO_DIR = Path(os.environ.get("KOKORO_DIR", str(Path.home() / ".cache" / "lekhni-tts")))
KOKORO_MODEL = KOKORO_DIR / "kokoro-v1.0.onnx"
KOKORO_VOICES = KOKORO_DIR / "voices-v1.0.bin"

_kokoro_lock = threading.Lock()
_kokoro_instance: Any = None


def get_kokoro() -> Any | None:
    global _kokoro_instance
    if Kokoro is None or sf is None:
        return None
    if not (KOKORO_MODEL.is_file() and KOKORO_VOICES.is_file()):
        return None
    if _kokoro_instance is None:
        with _kokoro_lock:
            if _kokoro_instance is None:
                _kokoro_instance = Kokoro(str(KOKORO_MODEL), str(KOKORO_VOICES))
    return _kokoro_instance


DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
EDGE_VOICE_RE = re.compile(r"^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9-]+$")

HEALTH_PAYLOAD = {
    "ok": True,
    "engine": "kokoro-82m" if (Kokoro is not None and KOKORO_MODEL.is_file()) else "edge-tts",
    "voices": {
        "hi": KOKORO_VOICE_HI if (Kokoro is not None and KOKORO_MODEL.is_file()) else VOICE_HI,
        "en": KOKORO_VOICE_EN if (Kokoro is not None and KOKORO_MODEL.is_file()) else VOICE_EN,
    },
}


class AudioCache:
    """Thread-safe bounded LRU cache for synthesized MP3 clips."""

    def __init__(self, max_entries: int = MAX_CACHE_CLIPS) -> None:
        self._max_entries = max_entries
        self._lock = threading.Lock()
        self._entries: OrderedDict[str, bytes] = OrderedDict()

    @staticmethod
    def make_key(voice: str, text: str) -> str:
        return hashlib.sha256(f"{voice}\0{text}".encode("utf-8")).hexdigest()

    def get(self, key: str) -> bytes | None:
        with self._lock:
            hit = self._entries.get(key)
            if hit is None:
                return None
            self._entries.move_to_end(key)
            return hit

    def put(self, key: str, audio: bytes) -> None:
        with self._lock:
            if key in self._entries:
                self._entries.move_to_end(key)
                self._entries[key] = audio
                return
            if len(self._entries) >= self._max_entries:
                self._entries.popitem(last=False)
            self._entries[key] = audio

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)


def select_voice(text: str, lang: str | None = None, requested_voice: Any = None) -> str:
    """Pick studio Indian neural voice from Devanagari script, lang, or explicit Edge voice."""
    if isinstance(requested_voice, str):
        candidate = requested_voice.strip()
        if candidate and EDGE_VOICE_RE.match(candidate):
            return candidate

    normalized_lang = (lang or "").strip().lower()
    if DEVANAGARI_RE.search(text) or normalized_lang in ("hi", "hinglish") or normalized_lang.startswith("hi-"):
        return VOICE_HI
    return VOICE_EN


async def _stream_edge_tts(text: str, voice: str) -> bytes:
    if edge_tts is None:
        raise RuntimeError("edge-tts package is not installed")
    communicate = edge_tts.Communicate(text, voice)
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


def synthesize_edge_tts(text: str, voice: str) -> bytes:
    """Synthesize MP3 audio bytes synchronously via zero-key edge-tts."""
    return asyncio.run(_stream_edge_tts(text, voice))


def synthesize_local_tts(text: str, voice: str) -> bytes:
    """Prefer 100% local Kokoro-82M (WAV), falling back to edge-tts (MP3) if unavailable."""
    kokoro = get_kokoro()
    if kokoro is not None:
        is_hi = voice.startswith("hi-") or voice.startswith("hf_") or DEVANAGARI_RE.search(text) is not None
        k_voice = KOKORO_VOICE_HI if is_hi else KOKORO_VOICE_EN
        k_lang = "hi" if is_hi else "en-us"
        try:
            samples, sample_rate = kokoro.create(text, voice=k_voice, speed=1.02, lang=k_lang)
            buf = io.BytesIO()
            sf.write(buf, samples, sample_rate, format="WAV")
            return buf.getvalue()
        except Exception:
            pass
    return synthesize_edge_tts(text, voice)


def _audio_mime(data: bytes) -> str:
    return "audio/wav" if data[:4] == b"RIFF" else "audio/mpeg"


class TtsHttpServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(
        self,
        server_address: tuple[str, int],
        handler_cls: type[BaseHTTPRequestHandler],
        *,
        cache: AudioCache | None = None,
        synthesizer: Callable[[str, str], bytes] = synthesize_edge_tts,
    ) -> None:
        self.cache = cache if cache is not None else AudioCache(MAX_CACHE_CLIPS)
        self.synthesizer = synthesizer
        super().__init__(server_address, handler_cls)


class TtsRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Never log request bodies or user text (Lekhni privacy rule).
        return

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "86400")

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        try:
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_bytes(self, status: int, content_type: str, data: bytes, *, cache_status: str, voice: str) -> None:
        try:
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "public, max-age=3600")
            self.send_header("X-TTS-Cache", cache_status)
            self.send_header("X-TTS-Voice", voice)
            self.end_headers()
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_OPTIONS(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path not in ("/tts", "/health", "/ollama/api/chat"):
            self._send_json(404, {"error": "Not found"})
            return
        try:
            self.send_response(204)
            self._send_cors_headers()
            self.send_header("Content-Length", "0")
            self.end_headers()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path == "/health":
            self._send_json(200, HEALTH_PAYLOAD)
            return
        if path == "/ollama/api/tags":
            ollama_base = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
            try:
                with urlopen(Request(f"{ollama_base}/api/tags", method="GET"), timeout=5) as resp:
                    data = resp.read()
                    self.send_response(resp.status)
                    self._send_cors_headers()
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
            except Exception as exc:  # noqa: BLE001
                self._send_json(502, {"error": f"Ollama tags failed: {type(exc).__name__}"})
            return
        self._send_json(404, {"error": "Not found"})

    def _proxy_ollama_chat(self, raw_body: bytes) -> None:
        ollama_base = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
        req = Request(
            f"{ollama_base}/api/chat",
            data=raw_body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urlopen(req, timeout=25) as resp:
                data = resp.read()
                self.send_response(resp.status)
                self._send_cors_headers()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        except Exception as exc:  # noqa: BLE001
            self._send_json(502, {"error": f"Ollama proxy failed: {type(exc).__name__}"})

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path not in ("/tts", "/ollama/api/chat"):
            self._send_json(404, {"error": "Not found"})
            return

        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            self._send_json(400, {"error": "Missing Content-Length"})
            return
        try:
            length = int(raw_len)
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length"})
            return
        if length <= 0 or length > MAX_REQUEST_BYTES:
            self._send_json(413 if length > MAX_REQUEST_BYTES else 400, {"error": "Invalid request size"})
            return

        raw_body = self.rfile.read(length)
        if path == "/ollama/api/chat":
            self._proxy_ollama_chat(raw_body)
            return
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"error": "Invalid JSON"})
            return
        if not isinstance(payload, dict):
            self._send_json(400, {"error": "Expected JSON object"})
            return

        text = payload.get("text")
        if not isinstance(text, str) or not text.strip():
            self._send_json(400, {"error": "Missing text"})
            return

        clean_text = text.strip()
        lang = payload.get("lang")
        voice = select_voice(clean_text, lang if isinstance(lang, str) else None, payload.get("voice"))

        server = self.server
        assert isinstance(server, TtsHttpServer)
        cache_key = server.cache.make_key(voice, clean_text)
        cached = server.cache.get(cache_key)
        if cached is not None:
            self._send_bytes(200, _audio_mime(cached), cached, cache_status="HIT", voice=voice)
            return

        try:
            audio = server.synthesizer(clean_text, voice)
        except Exception as exc:  # noqa: BLE001
            self._send_json(502, {"error": f"TTS synthesis failed: {type(exc).__name__}"})
            return

        if not audio:
            self._send_json(502, {"error": "Empty audio from TTS engine"})
            return

        server.cache.put(cache_key, audio)
        self._send_bytes(200, _audio_mime(audio), audio, cache_status="MISS", voice=voice)


def create_server(
    host: str = DEFAULT_HOST,
    port: int | None = None,
    *,
    synthesizer: Callable[[str, str], bytes] = synthesize_local_tts,
) -> TtsHttpServer:
    resolved_port = port if port is not None else int(os.environ.get("TTS_PORT", str(DEFAULT_PORT)))
    return TtsHttpServer((host, resolved_port), TtsRequestHandler, synthesizer=synthesizer)


def main() -> int:
    has_kokoro = Kokoro is not None and sf is not None and KOKORO_MODEL.is_file() and KOKORO_VOICES.is_file()
    if not has_kokoro and edge_tts is None:
        print(
            "Missing TTS dependency ('kokoro-onnx' or 'edge-tts').",
            file=sys.stderr,
        )
        return 1

    host = os.environ.get("TTS_HOST", DEFAULT_HOST)
    port = int(os.environ.get("TTS_PORT", str(DEFAULT_PORT)))
    server = create_server(host, port)
    if has_kokoro:
        threading.Thread(target=get_kokoro, daemon=True).start()
    engine_label = "kokoro-82m (local)" if has_kokoro else "edge-tts"
    print(f"Lekhni TTS server ({engine_label}) listening on http://{host}:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
