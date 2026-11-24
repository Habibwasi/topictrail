"""Ranking rules for search (BAC-56). Pure: no database, network or model imports (R-20).

- `hamming`: step 1 of semantic search, Hamming distance over the 1-bit copies (R-6).
- `rank`: cosine, best chunk per item, Reciprocal Rank Fusion, `RankedItem` (R-7, R-12, R-13).
- `snippet`: the `matchedChunk.snippet` cut (R-7).
"""
