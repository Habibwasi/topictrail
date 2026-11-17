from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from . import db, problems
from .api.browse_routes import router as browse_router
from .api.routes import router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    yield
    db.close_pool()


app = FastAPI(title="TopicTrail API", lifespan=lifespan)
problems.install(app)
app.include_router(router)
app.include_router(browse_router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
