from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from . import config, db, problems
from .api import privacy_routes
from .api.browse_routes import router as browse_router
from .api.routes import router
from .api.summary_routes import router as summary_router
from .jobs import routes as job_routes
from .jobs import runtime as jobs
from .no_store import NoStoreMiddleware


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    config.get_kek()  # a bad key backend configuration stops startup (BAC-47 R-1)
    jobs.start()
    yield
    jobs.stop()
    db.close_pool()


def create_app() -> FastAPI:
    app = FastAPI(title="TopicTrail API", lifespan=lifespan)
    app.add_middleware(NoStoreMiddleware)  # BAC-54 R-14a
    problems.install(app)
    app.include_router(router)
    app.include_router(privacy_routes.router)
    app.include_router(browse_router)  # BAC-41
    app.include_router(summary_router)  # BAC-58
    if config.job_queue_kind() == "cloudtasks":  # BAC-45 R-22: only Cloud Tasks calls these
        app.include_router(job_routes.router)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
