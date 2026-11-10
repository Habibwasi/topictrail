from fastapi import FastAPI

from .problems import install_problem_handlers

app = FastAPI(title="TopicTrail API")
install_problem_handlers(app)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
