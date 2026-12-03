# rex-data-collection

Current release: `v0.1.1`. Versions follow rex-core's rule: [RELEASING.md](https://github.com/bric-digital/rex-core/blob/main/RELEASING.md).

Shared REX module providing the event-to-IndexedDB data collection pipeline:
content processing, configuration hashing, annotators, a debounced IndexedDB
queue, and PDK-shaped metadata building.

It is an upstream (mid-hierarchy) module. It is never composed into an
extension on its own. Consumers extend the abstract `REXDataCollectionModule`
and implement three seams:

- `configKey()`: the configuration section name (e.g. `'local_download'`).
- `databaseName()`: the IndexedDB database name for this consumer.
- `exportPoints(records)`: the sink. Where collected points go.

`rex-local-download` extends this base to write a downloadable JSON file.

## Testing Notes

This module runs tests in page context via a shim + static page because its job is the event→IndexedDB pipeline. The pdk-style Express server only exists because pdk talks to a PDK endpoint; rex-data-collection has nothing to POST to, so http-server may be sufficient.

## Releasing a new version

1. Update the `version` field in `package.json` (e.g. `0.1.0` → `0.2.0`).
2. Commit that change to `main`.
3. Create and push a tag that exactly matches the version, prefixed with `v`:
   ```bash
   git tag v0.2.0
   git push origin v0.2.0
   ```
4. CI runs the full build and test suite, then publishes a GitHub release automatically. The release notes will include the consumer reference line — e.g. `github:bric-digital/rex-data-collection#v0.2.0`.

The tag and `package.json` version must match exactly; CI will fail with an error if they differ.

For a pre-release, use a version string that contains a hyphen (e.g. `0.2.0-beta.1`). The GitHub release will be marked as pre-release automatically.

## PDK migration (planned)

`rex-passive-data-kit` predates this module and currently carries its own copy
of the pipeline. When the PDK team is ready, PDK collapses onto this base:
extend `REXDataCollectionModule`, keep PDK-only concerns (nacl field
encryption, gzip, the cpu/display/memory/storage system-status point, and the
synchronous `transmitSynchronousEvent` path) in the PDK subclass, implement
`exportPoints()` as the server upload, and delete the now-shared pipeline. That
migration is the point at which the remaining duplication disappears. Until
then this module mirrors PDK's proven pipeline.
