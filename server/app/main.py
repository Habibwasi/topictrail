from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from . import db, problems
from .api.routes import router
from .jobs import runtime as jobs


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    jobs.start()
    yield
    jobs.stop()
    db.close_pool()


app = FastAPI(title="TopicTrail API", lifespan=lifespan)
problems.install(app)
app.include_router(router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
