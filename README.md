# rex-data-collection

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

## PDK migration (planned)

`rex-passive-data-kit` predates this module and currently carries its own copy
of the pipeline. When the PDK team is ready, PDK collapses onto this base:
extend `REXDataCollectionModule`, keep PDK-only concerns (nacl field
encryption, gzip, the cpu/display/memory/storage system-status point, and the
synchronous `transmitSynchronousEvent` path) in the PDK subclass, implement
`exportPoints()` as the server upload, and delete the now-shared pipeline. That
migration is the point at which the remaining duplication disappears. Until
then this module mirrors PDK's proven pipeline.
