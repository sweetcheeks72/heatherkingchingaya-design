"""Real loopback regression for browser asset bursts, without retries."""
from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
from functools import partial
from http.server import SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread, Barrier
from urllib.request import urlopen
import time

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location('preview_server', ROOT / 'scripts/preview_server.py')
module = module_from_spec(spec)
spec.loader.exec_module(module)
server = module.PreviewServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
barrier = Barrier(24)
expected = (ROOT / 'app.js').read_bytes()

def read_asset(_):
    barrier.wait(timeout=5)
    with urlopen(f'http://127.0.0.1:{server.server_port}/app.js', timeout=5) as response:
        assert response.status == 200
        assert response.read() == expected

started = time.monotonic()
try:
    with ThreadPoolExecutor(max_workers=24) as pool:
        list(pool.map(read_asset, range(24)))
    print(f'PASS: 24 simultaneous real HTTP requests, exact asset bytes, no retries ({time.monotonic()-started:.2f}s)')
finally:
    server.shutdown()
    server.server_close()
    thread.join(timeout=5)
    assert not thread.is_alive()
