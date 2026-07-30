# Hebrew Full-Text Search Verification — `idx_leads_search`

**Method:** real Postgres 16 (`postgres:16-alpine`, throwaway Docker container, no app code involved), loaded with realistic Hebrew company names, queried with the exact `to_tsvector('simple', ...)` expression used in `idx_leads_search`. Not a theoretical claim — every result below is actual `psql` output.

## Test data
Six company names covering the realistic edge cases: plain Hebrew, hyphenated Hebrew, a name with `ושות'` (apostrophe), a parenthesized year, a mixed Hebrew/English name, and the ubiquitous `בע"מ` (Ltd.) suffix.

## Results

| Test | Result |
|---|---|
| Plain Hebrew word match (`אלפא` → "טכנולוגיות אלפא בע\"מ") | ✅ matched |
| Prefix search (`אלפ:*` → same row) | ✅ matched — confirms "search as you type" works |
| Hyphenated Hebrew, search the non-hyphenated word (`הנגב` → "בוני הנגב - קבלנות...") | ✅ matched |
| Hyphenated compound word (`אבן-גבירול`) | Indexed **both** as the full compound token and as split parts (`אבן`, `גבירול`) — both are independently searchable |
| Mixed Hebrew/English name, search English part (`Import` → "Import-Export כהן בע\"מ") | ✅ matched |
| Parenthesized year (`2010` → "...דוד לוי (2010) בע\"מ") | ✅ matched as a bare token |
| Phone number / registration number | Tokenizes into fragments (e.g. `050` and `-1234567` split) — **not reliable via FTS**, confirmed the existing design choice to search these via plain `LIKE`, not the tsvector index |

## One documented gotcha

The `בע"מ` suffix (present on almost every Israeli company name) splits into two separate generic tokens, `בע` and `מ`, because of the internal geresh/quote character. Confirmed via `ts_debug`:

```
(word, ..., בע, {simple}, simple, {בע})
(blank, "Space symbols", """, {}, ,)
(word, ..., מ, {simple}, simple, {מ})
```

This isn't a bug — `בע"מ` carries no distinguishing search value on any Israeli company name anyway — but worth knowing so nobody is surprised that searching `בע` alone returns nearly every row.

## Conclusion

`to_tsvector('simple', ...)` handles Hebrew correctly for this use case: word-level tokenization, hyphen handling, prefix search, and mixed-script names all work as needed for the admin table's search box (spec §9.2). No custom Hebrew text-search configuration is required.
