"""Topic summaries (BAC-58, applying the BAC-17 design).

Everything here except `endpoint.py` is pure: no database, network or job imports, so CI
tests it directly (BAC-17 R-23). `endpoint.py` is the only module that talks to the model.
"""
