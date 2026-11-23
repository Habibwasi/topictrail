"""Errors of the embedding package, importable without loading the model libraries."""


class ModelUnavailableError(RuntimeError):
    """The model files are missing or can't be loaded. Jobs retry later."""
