"""Topic grouping (BAC-57). Pure: no database, network or job imports (R-11).

`vectors` builds item vectors, `kmeans` and `bertopic` group them, `naming` names the groups,
`matching` keeps topic IDs stable across rebuilds and `fingerprint` tells whether the input
changed. The clustering libraries are imported inside the functions that use them, so the API
process never loads them (R-9a).
"""
