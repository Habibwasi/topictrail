"""`Cache-Control: private, no-store` on every `/v1` response (BAC-54 R-14a).

The dashboard reaches the API through a Firebase Hosting rewrite, and Hosting's CDN may
cache a Cloud Run response that allows it. API responses hold a user's own data, so
they're never stored. A plain ASGI middleware, so it also covers error responses built
by exception handlers. An unhandled 500 comes from Starlette's outermost layer without
the header; Hosting doesn't cache a response that has no `Cache-Control`.
"""

from starlette.types import ASGIApp, Message, Receive, Scope, Send

PREFIX = "/v1"
HEADER = (b"cache-control", b"private, no-store")


def is_api_path(path: str) -> bool:
    return path == PREFIX or path.startswith(PREFIX + "/")


class NoStoreMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not is_api_path(scope["path"]):
            await self.app(scope, receive, send)
            return

        async def send_no_store(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = [h for h in message.get("headers", []) if h[0].lower() != HEADER[0]]
                message = {**message, "headers": [*headers, HEADER]}
            await send(message)

        await self.app(scope, receive, send_no_store)
