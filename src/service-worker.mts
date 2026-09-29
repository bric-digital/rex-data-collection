import { REXConfiguration } from '@bric/rex-core/common'
import rexCorePlugin, { REXServiceWorkerModule } from '@bric/rex-core/service-worker'
import stringify from 'json-stable-stringify'
import { REXContentProcessorManager } from '@bric/rex-content-processing/library'

const DEFAULT_DATABASE_VERSION = 1

export interface REXPointMetadata {
  source: string,
  generator: string,
  'generator-id': string,
  timestamp: number,
  timezone: string,
  'configuration-hash'?: string,
}

export interface REXDataPoint {
  date?: number,
  configurationHash?: string,
  'passive-data-metadata'?: REXPointMetadata,
  [key: string]: any, // eslint-disable-line @typescript-eslint/no-explicit-any
}

export interface REXDataPointRecord {
  dataPointId?: number,
  generatorId: string,
  dataPoint: REXDataPoint,
  date: number,
}

export class DataPointAnnotator {
  annotate(dataPoint: REXDataPoint): Promise<void> { // eslint-disable-line @typescript-eslint/no-unused-vars
    return new Promise<void>((resolve) => { resolve() })
  }

  toString(): string { return 'DataPointAnnotator' }
}

export class REXDataCollectionModule extends REXServiceWorkerModule {
  database: IDBDatabase | null = null
  queuedPoints: REXDataPointRecord[] = []
  lastPersisted: number = 0
  dataPointAnnotators: DataPointAnnotator[] = []

  constructor() {
    super()

    if (new.target === REXDataCollectionModule) {
      throw new Error('REXDataCollectionModule is abstract; extend it in a module subclass')
    }
  }

  configKey(): string {
    throw new Error('Implement configKey() in the subclass')
  }

  databaseName(): string {
    throw new Error('Implement databaseName() in the subclass')
  }

  databaseVersion(): number { return DEFAULT_DATABASE_VERSION }

  storeName(): string { return 'dataPoints' }

  shouldCollect(): boolean { return true }

  registerDataPointAnnotator(annotator: DataPointAnnotator): void {
    this.dataPointAnnotators.push(annotator)
  }

  setup() {
    const request = indexedDB.open(this.databaseName(), this.databaseVersion())

    request.onerror = (event) => {
      console.error(`[rex-data-collection] Unable to open database: ${event}`)
    }

    request.onsuccess = () => {
      this.database = request.result
      console.log(`[rex-data-collection] Successfully opened database ${this.databaseName()}.`)
    }

    request.onupgradeneeded = (event) => {
      this.database = request.result

      switch ((event as IDBVersionChangeEvent).oldVersion) {
        case 0: {
          const dataPoints = this.database.createObjectStore(this.storeName(), {
            keyPath: 'dataPointId',
            autoIncrement: true
          })

          dataPoints.createIndex('generatorId', 'generatorId', { unique: false })
          dataPoints.createIndex('date', 'date', { unique: false })

          console.log(`[rex-data-collection] Created object store ${this.storeName()}.`)
        }
      }
    }

    this.refreshConfiguration()

    // The retry timer alone is not reliable in an MV3 worker; re-read whenever
    // the stored configuration actually changes so enablement is deterministic.
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.REXConfiguration !== undefined) {
        this.refreshConfiguration()
      }
    })
  }

  refreshConfiguration() {
    rexCorePlugin.fetchConfiguration()
      .then((configuration: REXConfiguration) => {
        if (configuration !== undefined) {
          const section = (configuration as any)[this.configKey()] // eslint-disable-line @typescript-eslint/no-explicit-any

          if (section !== undefined) {
            this.updateConfiguration(section)
            return
          }
        }

        setTimeout(() => { this.refreshConfiguration() }, 1000)
      })
  }

  updateConfiguration(section: Record<string, unknown>): void { // eslint-disable-line @typescript-eslint/no-unused-vars
    // Subclasses override to read their configuration section.
  }

  clearRecords(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.database === null) {
        resolve()
        return
      }

      const request = this.database.transaction([this.storeName()], 'readwrite').objectStore(this.storeName()).clear()

      request.onsuccess = () => {
        console.log('[rex-data-collection] All data cleared.')
        resolve()
      }

      request.onerror = (event) => {
        console.error('[rex-data-collection] Failed to clear data:', event)
        reject(event)
      }
    })
  }

  deleteRecords(dataPointIds: number[]): Promise<number> {
    return this.persistDataPoints().then(() => {
      return new Promise<number>((resolve) => {
        if (dataPointIds.length === 0 || this.database === null) {
          resolve(0)
          return
        }

        const objectStore = this.database.transaction([this.storeName()], 'readwrite').objectStore(this.storeName())

        const pending = [...dataPointIds]

        let deleted = 0

        const deleteNext = () => {
          const dataPointId = pending.pop()

          if (dataPointId === undefined) {
            resolve(deleted)
            return
          }

          const request = objectStore.delete(dataPointId)

          request.onsuccess = () => {
            deleted += 1
            deleteNext()
          }

          request.onerror = (event) => {
            console.error(`[rex-data-collection] Failed to delete record ${dataPointId}:`, event)
            deleteNext()
          }
        }

        deleteNext()
      })
    })
  }

  updateRecords(records: REXDataPointRecord[]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (records.length === 0 || this.database === null) {
        resolve()
        return
      }

      const record = records.pop()

      if (record === undefined) {
        resolve()
        return
      }

      const request = this.database.transaction([this.storeName()], 'readwrite').objectStore(this.storeName()).put(record)

      request.onsuccess = () => { this.updateRecords(records).then(resolve, reject) }

      request.onerror = (event) => {
        console.error('[rex-data-collection] Record update failed:', event)
        reject(event)
      }
    })
  }

  resolveIdentifier(): Promise<string> {
    // Ask rex-core directly: a service worker cannot chrome.runtime.sendMessage
    // to itself, so the message API is only for other extension contexts.
    return new Promise<string>((resolve) => {
      const handled = rexCorePlugin.handleMessage({ messageType: 'getIdentifier' }, null, (identifier: string) => {
        resolve((identifier === undefined || identifier === null ? 'unknown-id' : identifier).toString().trim())
      })

      if (handled !== true) {
        resolve('unknown-id')
      }
    })
  }

  buildMetadata(record: REXDataPointRecord, identifier: string, userAgent: string): REXPointMetadata {
    const metadata: REXPointMetadata = {
      source: identifier,
      generator: record.generatorId + ': ' + userAgent,
      'generator-id': record.generatorId,
      timestamp: record.date / 1000,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }

    if (record.dataPoint.configurationHash !== undefined) {
      metadata['configuration-hash'] = record.dataPoint.configurationHash
    }

    return metadata
  }

  enrichRecords(records: REXDataPointRecord[]): Promise<REXDataPoint[]> {
    const manifest = chrome.runtime.getManifest()
    const userAgent = manifest.name + '/' + manifest.version + ' ' + navigator.userAgent

    return this.resolveIdentifier()
      .then((identifier) => {
        return records.map((record) => {
          const enriched: REXDataPoint = { ...record.dataPoint }

          enriched['passive-data-metadata'] = this.buildMetadata(record, identifier, userAgent)

          delete enriched.configurationHash

          return enriched
        })
      })
  }

  exportPoints(records: REXDataPointRecord[]): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
    throw new Error('Implement exportPoints() in the subclass')
  }

  logEvent(event: object) {
    if (this.shouldCollect() === false) {
      return
    }

    if (event !== undefined) {
      const name = (event as Record<string, unknown>)['name']

      if (['', null, undefined].includes(name as any) === false) { // eslint-disable-line @typescript-eslint/no-explicit-any
        console.log('[rex-data-collection] Enqueue data point for logging:')
        console.log(event)

        REXContentProcessorManager.getInstance().processContent(event)
          .then((processed) => {
            this.enqueueDataPoint(name as string, processed)
          })
      }
    }
  }

  enqueueDataPoint(generatorId: string, dataPoint: REXDataPoint) {
    if (generatorId === null || dataPoint === null) {
      return
    }

    rexCorePlugin.fetchConfiguration()
      .then((configuration: REXConfiguration) => {
        const record: REXDataPointRecord = { generatorId, dataPoint, date: 0 }

        if (dataPoint.date !== undefined) {
          let dateObj = dataPoint.date as any // eslint-disable-line @typescript-eslint/no-explicit-any

          if (dateObj instanceof Date) {
            dateObj = dateObj.getTime()
          }

          record.date = dateObj
        } else {
          record.date = Date.now()
        }

        const persistPoint = (toPersist: REXDataPointRecord) => {
          this.annotateDataPoint(toPersist.dataPoint)
            .then(() => {
              this.queuedPoints.push(toPersist)

              if (this.queuedPoints.length > 0 && (Date.now() - this.lastPersisted) > 1000) {
                this.persistDataPoints()
                  .then((pointsSaved: number) => {
                    console.log(`[rex-data-collection] ${pointsSaved} points saved successfully.`)
                  })
              }
            })
        }

        const configString = stringify(configuration)

        if (configString !== undefined) {
          rexCorePlugin.generateHash(configString)
            .then((configHash) => {
              record.dataPoint.configurationHash = `${configHash}`
              persistPoint(record)
            })
        } else {
          persistPoint(record)
        }
      })
  }

  annotateDataPoint(dataPoint: REXDataPoint): Promise<void> {
    const pending = [...this.dataPointAnnotators]

    return new Promise<void>((resolve) => {
      const nextAnnotation = () => {
        if (pending.length === 0) {
          resolve()
        } else {
          const next = pending.pop()

          if (next !== undefined) {
            next.annotate(dataPoint).then(() => { nextAnnotation() })
          } else {
            resolve()
          }
        }
      }

      nextAnnotation()
    })
  }

  persistDataPoints(): Promise<number> {
    return new Promise<number>((resolve) => {
      this.lastPersisted = Date.now()

      let pointsSaved = 0

      const storePoint = () => {
        if (this.queuedPoints.length === 0 || this.database === null) {
          resolve(pointsSaved)
        } else {
          const objectStore = this.database.transaction([this.storeName()], 'readwrite').objectStore(this.storeName())
          const point = this.queuedPoints.pop()

          if (point !== undefined) {
            const request = objectStore.add(JSON.parse(JSON.stringify(point)))

            request.onsuccess = () => {
              console.log(`[rex-data-collection] Data point saved: ${point.generatorId}.`)
              pointsSaved += 1
              storePoint()
            }

            request.onerror = (event) => {
              console.error(`[rex-data-collection] Data point save failed: ${point.generatorId}.`)
              console.error(event)
              resolve(pointsSaved)
            }
          }
        }
      }

      storePoint()
    })
  }

  getAllRecords(): Promise<REXDataPointRecord[]> {
    return this.persistDataPoints().then(() => {
      return new Promise<REXDataPointRecord[]>((resolve) => {
        if (this.database === null) {
          resolve([])
          return
        }

        const request = this.database.transaction([this.storeName()], 'readonly').objectStore(this.storeName()).getAll()

        request.onsuccess = () => { resolve(request.result) }
        request.onerror = () => { resolve([]) }
      })
    })
  }

  countRecords(): Promise<number> {
    return this.persistDataPoints().then(() => {
      return new Promise<number>((resolve) => {
        if (this.database === null) {
          resolve(0)
          return
        }

        const request = this.database.transaction([this.storeName()], 'readonly').objectStore(this.storeName()).count()

        request.onsuccess = () => { resolve(request.result) }
        request.onerror = () => { resolve(0) }
      })
    })
  }
}
