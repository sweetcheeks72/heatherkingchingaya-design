"""Serve this static checkout locally with capacity for browser asset bursts."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket

ROOT = Path(__file__).resolve().parents[1]


class PreviewServer(ThreadingHTTPServer):
    # Older Python versions default to five queued connections. Chromium and the
    # live harness can open more at once; use the platform's supported backlog.
    request_queue_size = socket.SOMAXCONN


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=4184)
    args = parser.parse_args()
    with PreviewServer(('127.0.0.1', args.port), partial(SimpleHTTPRequestHandler, directory=str(ROOT))) as server:
        print(f'http://127.0.0.1:{server.server_port}/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
