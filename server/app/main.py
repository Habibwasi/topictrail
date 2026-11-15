from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from . import config, db, problems
from .api.routes import router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    config.get_kek()  # a bad key backend configuration stops startup (BAC-47 R-1)
    yield
    db.close_pool()


app = FastAPI(title="TopicTrail API", lifespan=lifespan)
problems.install(app)
app.include_router(router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
