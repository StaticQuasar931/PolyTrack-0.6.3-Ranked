# Ranked incremental checkpoint validation

This test helper validates decoded Firestore query pages against an
independently authenticated manifest. It does not authenticate manifests,
read Firebase, publish standings, or authorize resume. Authenticate the
encrypted artifact and verify sealed file digests before calling it.

Run the synthetic tests:

    node --test tools/check-incremental-page.test.mjs

Check pages in capture order, using a single pinned cutoff, the same lower
bound, the saved composite cursor (ingestion timestamp and document name),
and one shared set of seen document names. Mark only the final short page as
terminal. Never treat a full page or an expired Firestore read point as proof
that a capture can resume or that the query is complete.

The ingestion query does not prove legacy edits, omitted timestamps, or
deletions. Do not publish a snapshot or grant event points from page
validation alone. Replay verification and scoped standings validation are
separate requirements. Store raw pages, ciphertext, keys, and proof ledgers
in the private operator handoff, not in this repository.
