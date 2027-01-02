# -*- coding: utf-8 -*-
"""
DeepSeek 本地转发（AI 兜底通道）
------------------------------------------------
页面里把 Base URL 改成 http://127.0.0.1:8899 即可。

为什么要它：
  浏览器（尤其是长时间未重启、或开着代理/VPN 的 Edge）可能把请求发不到外网，
  报 "Failed to fetch"。这个脚本在本机起一个转发服务，用 Python 的直连
  （已验证通）替浏览器把请求送到 api.deepseek.com，再把结果原样返回。

用法：
  双击同目录的 启动AI转发.bat  （或 python ai_bridge.py）
  看到 "READY" 就说明起来了，窗口不要关。
"""
import json
import sys
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

UPSTREAM = "https://api.deepseek.com"
PORT = 8899

# 关键：不走系统代理（本机环境变量里有 HTTP_PROXY，会干扰转发）
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "authorization,content-type")
        self.send_header("Access-Control-Allow-Methods", "POST,OPTIONS")
        self.send_header("Access-Control-Max-Age", "86400")

    def _send(self, code, data, ctype="application/json"):
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        # 健康检查
        if self.path in ("/", "/health", "/ping"):
            self._send(200, json.dumps({"ok": True, "upstream": UPSTREAM}).encode())
        else:
            self._send(404, b'{"error":"only POST /chat/completions"}')

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n) if n else b""
            req = urllib.request.Request(
                UPSTREAM + self.path,
                data=body,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": self.headers.get("Authorization", ""),
                },
            )
            try:
                with _opener.open(req, timeout=180) as r:
                    data, code = r.read(), r.status
            except urllib.error.HTTPError as e:
                data, code = e.read(), e.code
            except Exception as e:
                msg = json.dumps(
                    {"error": {"message": "本地转发也连不上上游：" + repr(e)}},
                    ensure_ascii=False,
                ).encode("utf-8")
                self._send(502, msg)
                print("  [上游失败] " + repr(e))
                return
            self._send(code, data)
            print("  %s %s -> %s (%d bytes)" % (self.command, self.path, code, len(data)))
        except Exception as e:
            print("  [处理异常] " + repr(e))


def main():
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError as e:
        print("端口被占用（%s）。可能已经开着一个了，直接用就行。" % e)
        input("回车退出…")
        return
    print("=" * 52)
    print("  DeepSeek 本地转发已启动")
    print("  READY  http://127.0.0.1:%d" % PORT)
    print("  在应用里把 Base URL 填成上面这个地址即可")
    print("  这个窗口不要关，训练完再关")
    print("=" * 52)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")


if __name__ == "__main__":
    main()
