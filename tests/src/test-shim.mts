import rexCorePlugin, { registerREXModule, dispatchEvent } from '@bric/rex-core/service-worker'
import { REXDataCollectionModule, REXDataPoint, REXDataPointRecord } from '../../src/service-worker.mts'
import { DateString } from '@bric/rex-types/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = globalThis as any

// Route chrome.runtime.sendMessage to rex-core's message handler so the base
// module's getIdentifier call resolves against the mocked storage.
g.chrome.runtime.sendMessage = (message: Record<string, unknown>): Promise<unknown> => {
  return new Promise((resolve) => { rexCorePlugin.handleMessage(message, {}, resolve) })
}

class TestCollectionModule extends REXDataCollectionModule {
  moduleName(): string { return 'TestCollectionModule' }
  configKey(): string { return 'data_collection_test' }
  databaseName(): string { return 'rex_data_collection_test' }
  exportPoints(records: REXDataPointRecord[]): Promise<REXDataPoint[]> {
    return this.enrichRecords(records)
  }
}

const plugin = new TestCollectionModule()
registerREXModule(plugin)

g.__collectionPlugin = plugin
g.__REXDataCollectionModule = REXDataCollectionModule
g.__dispatchEvent = dispatchEvent
g.__DateString = DateString
g.__flushDataPoints = () => new Promise<number>((resolve) => {
  setTimeout(() => { plugin.persistDataPoints().then(resolve) }, 500)
})
g.__sendMessage = (message: Record<string, unknown>): Promise<unknown> =>
  new Promise((resolve) => { rexCorePlugin.handleMessage(message, {}, resolve) })
g.__collectionShimLoaded = true
