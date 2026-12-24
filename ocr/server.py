"""Private, token-protected OCR endpoint. Terminate TLS at a trusted reverse proxy."""
import hmac
import json
import os
import resource
import subprocess
import tempfile
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

TOKEN = os.environ.get("OCR_TOKEN", "")
if len(TOKEN) < 32:
    raise SystemExit("Set a random OCR_TOKEN of at least 32 characters.")
MAX_BYTES = 5_000_000


def limits():
    resource.setrlimit(resource.RLIMIT_CPU, (90, 90))
    resource.setrlimit(resource.RLIMIT_AS, (1_000_000_000, 1_000_000_000))
    resource.setrlimit(resource.RLIMIT_FSIZE, (100_000_000, 100_000_000))


def run(args, deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError()
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          timeout=remaining, preexec_fn=limits).stdout


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def respond(self, status, value):
        data = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        self.connection.settimeout(15)
        if self.path != "/ocr" or not hmac.compare_digest(
            self.headers.get("Authorization", ""), "Bearer " + TOKEN
        ):
            return self.respond(403, {"error": "Forbidden"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BYTES or self.headers.get_content_type() != "application/pdf":
                return self.respond(400, {"error": "Invalid PDF request"})
            data = self.rfile.read(size)
            if len(data) != size or not data.startswith(b"%PDF-"):
                return self.respond(400, {"error": "Invalid PDF"})
            deadline = time.monotonic() + 100
            with tempfile.TemporaryDirectory() as directory:
                pdf = Path(directory) / "input.pdf"
                pdf.write_bytes(data)
                prefix = str(Path(directory) / "page")
                run(["pdftoppm", "-f", "1", "-l", "10", "-scale-to", "1800", "-png", str(pdf), prefix], deadline)
                pages = sorted(Path(directory).glob("page-*.png"))
                parts = []
                for page in pages:
                    parts.append(run(["tesseract", str(page), "stdout", "-l", "eng"], deadline).decode("utf-8", "replace"))
                result = "\n".join(parts)[:100000]
            self.respond(200, {"text": result})
        except (ValueError, OSError, TimeoutError, subprocess.SubprocessError):
            self.respond(422, {"error": "OCR could not process this PDF"})


HTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
