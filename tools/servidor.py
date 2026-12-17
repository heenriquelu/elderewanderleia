"""Servidor local para testar o site sem cache do navegador.

Uso (na pasta do projeto):
    python3 tools/servidor.py          -> http://localhost:8765/
    python3 tools/servidor.py 9000     -> outra porta
"""
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()


if __name__ == "__main__":
    handler = functools.partial(NoCacheHandler, directory=ROOT)
    with http.server.ThreadingHTTPServer(("", PORT), handler) as httpd:
        print(f"Site em http://localhost:{PORT}/  (Ctrl+C para parar)")
        httpd.serve_forever()
