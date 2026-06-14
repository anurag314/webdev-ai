import http.server
import socketserver
import json
import urllib.parse
import os

PORT = 8001
WEB_DIR = os.path.dirname(os.path.abspath(__file__))

class Handler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path == '/mock-gemini':
            length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(length).decode('utf-8')
            try:
                data = json.loads(body)
                # Extract the last user message from contents if present
                user_text = ''
                contents = data.get('contents')
                if isinstance(contents, list) and contents:
                    # find last part text
                    last = contents[-1]
                    parts = last.get('parts') if isinstance(last, dict) else None
                    if parts and isinstance(parts, list) and parts[0].get('text'):
                        user_text = parts[0]['text']
                # Craft a simple mock reply
                reply = f"This is a mock reply to: {user_text[:200]}"
            except Exception:
                reply = "This is a mock reply."

            resp = {
                'candidates': [
                    { 'content': { 'parts': [ { 'text': reply } ] } }
                ]
            }
            resp_bytes = json.dumps(resp).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(resp_bytes)))
            self.end_headers()
            self.wfile.write(resp_bytes)
        else:
            self.send_error(404, 'Not Found')

if __name__ == '__main__':
    os.chdir(WEB_DIR)
    with socketserver.TCPServer(("", PORT), Handler) as httpd:
        print(f"Serving mock site + API on http://localhost:{PORT}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\nShutting down')
            httpd.server_close()
