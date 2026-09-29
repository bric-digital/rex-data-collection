import { test, expect } from '@playwright/test'

async function waitForShim(page: import('@playwright/test').Page) {
  await page.waitForFunction(() => (window as any).__collectionShimLoaded === true)
}

test.describe('REXDataCollectionModule — setup', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/test-page.html')
    await waitForShim(page)
  })

  test('subclass reports its module name', async ({ page }) => {
    const name = await page.evaluate(() => (window as any).__collectionPlugin.moduleName())
    expect(name).toBe('TestCollectionModule')
  })

  test('opens its IndexedDB database on setup', async ({ page }) => {
    await page.waitForFunction(() => (window as any).__collectionPlugin.database !== null)
    const dbName = await page.evaluate(() => (window as any).__collectionPlugin.database.name)
    expect(dbName).toBe('rex_data_collection_test')
  })

  test('abstract base cannot be instantiated directly', async ({ page }) => {
    const threw = await page.evaluate(() => {
      try {
        new (window as any).__REXDataCollectionModule()
        return false
      } catch (e) {
        return true
      }
    })
    expect(threw).toBe(true)
  })
})

async function seedConfig(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    ;(window as any).chrome.storage.local._data.rexIdentifier = 'test-participant-001'
    ;(window as any).chrome.storage.local._data.REXConfiguration = { data_collection_test: {} }
  })
  await page.evaluate(() => (window as any).__collectionPlugin.refreshConfiguration())
}

async function dispatch(page: import('@playwright/test').Page, name: string, extra: Record<string, unknown> = {}) {
  await page.evaluate(async ({ name, extra }) => {
    ;(window as any).__dispatchEvent({ name, ...extra, date: Date.now() })
    await (window as any).__flushDataPoints()
  }, { name, extra })
}

test.describe('REXDataCollectionModule — collection pipeline', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/test-page.html')
    await page.waitForFunction(() => (window as any).__collectionShimLoaded === true)
    await page.waitForFunction(() => (window as any).__collectionPlugin.database !== null)
    await seedConfig(page)
  })

  test('logEvent persists a record to the store', async ({ page }) => {
    await dispatch(page, 'pipeline-test', { foo: 'bar' })
    const records = await page.evaluate(() => (window as any).__collectionPlugin.getAllRecords())
    expect((records as any[]).length).toBeGreaterThanOrEqual(1)
    expect((records as any[])[0].generatorId).toBe('pipeline-test')
  })

  test('persisted record carries a configuration hash', async ({ page }) => {
    await dispatch(page, 'hash-test', {})
    const records = await page.evaluate(() => (window as any).__collectionPlugin.getAllRecords())
    expect((records as any[])[0].dataPoint.configurationHash).toBeTruthy()
  })

  test('logEvent ignores events without a name', async ({ page }) => {
    await page.evaluate(() => { (window as any).__collectionPlugin.logEvent({ foo: 'no-name' }) })
    await page.waitForTimeout(1500)
    const count = await page.evaluate(() => (window as any).__collectionPlugin.countRecords())
    expect(count).toBe(0)
  })

  // Producers such as rex-spider-chatgpt dispatch DateString objects in the
  // same realm, so nothing serializes them before IndexedDB's structured
  // clone, which keeps only originalValue and empties the Temporal value.
  test('a DateString in an event is stored as its ISO timestamp', async ({ page }) => {
    const started = await page.evaluate(async () => {
      const w = window as any
      w.__dispatchEvent({ name: 'date-string-test', started: new w.__DateString(1790105361.001933), date: Date.now() })
      await w.__flushDataPoints()
      const records = await w.__collectionPlugin.getAllRecords()
      return records[0].dataPoint.started
    })
    expect(started).toBe('2026-09-22T19:29:21.001933056Z')
  })
})

test.describe('REXDataCollectionModule — enrichment and export', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/test-page.html')
    await page.waitForFunction(() => (window as any).__collectionShimLoaded === true)
    await page.waitForFunction(() => (window as any).__collectionPlugin.database !== null)
    await seedConfig(page)
  })

  test('enrichRecords adds PDK-shaped metadata using the rex-core identifier', async ({ page }) => {
    await dispatch(page, 'enrich-test', { custom: 'value' })

    const enriched = await page.evaluate(async () => {
      const records = await (window as any).__collectionPlugin.getAllRecords()
      return (window as any).__collectionPlugin.exportPoints(records)
    }) as any[]

    const meta = enriched[0]['passive-data-metadata']
    expect(meta.source).toBe('test-participant-001')
    expect(meta['generator-id']).toBe('enrich-test')
    expect(meta.generator).toContain('enrich-test')
    expect(meta.generator).toContain('Rex Data Collection Test')
    expect(typeof meta.timestamp).toBe('number')
    expect(typeof meta.timezone).toBe('string')
    expect(meta['configuration-hash']).toBeTruthy()
    expect(enriched[0].configurationHash).toBeUndefined()
  })

  test('clearRecords empties the store', async ({ page }) => {
    await dispatch(page, 'clear-test', {})
    await page.evaluate(() => (window as any).__collectionPlugin.clearRecords())
    const count = await page.evaluate(() => (window as any).__collectionPlugin.countRecords())
    expect(count).toBe(0)
  })

  test('deleteRecords removes only the named records', async ({ page }) => {
    await dispatch(page, 'delete-a', {})
    await dispatch(page, 'delete-keep', {})
    await dispatch(page, 'delete-b', {})

    const before = await page.evaluate(() => (window as any).__collectionPlugin.getAllRecords()) as any[]
    expect(before.length).toBe(3)

    const doomedIds = before.filter((r) => r.generatorId !== 'delete-keep').map((r) => r.dataPointId)
    const deleted = await page.evaluate((ids) => (window as any).__collectionPlugin.deleteRecords(ids), doomedIds)
    expect(deleted).toBe(2)

    const after = await page.evaluate(() => (window as any).__collectionPlugin.getAllRecords()) as any[]
    expect(after.length).toBe(1)
    expect(after[0].generatorId).toBe('delete-keep')
  })

  test('deleteRecords with an empty list deletes nothing', async ({ page }) => {
    await dispatch(page, 'delete-none', {})

    const deleted = await page.evaluate(() => (window as any).__collectionPlugin.deleteRecords([]))
    expect(deleted).toBe(0)

    const count = await page.evaluate(() => (window as any).__collectionPlugin.countRecords())
    expect(count).toBe(1)
  })

  test('getAllRecords flushes queued points before reading', async ({ page }) => {
    await page.evaluate(() => {
      ;(window as any).__collectionPlugin.queuedPoints.push({
        generatorId: 'queued-only', dataPoint: { foo: 1 }, date: Date.now()
      })
    })

    const records = await page.evaluate(() => (window as any).__collectionPlugin.getAllRecords()) as any[]
    expect(records.some((r) => r.generatorId === 'queued-only')).toBe(true)

    const queueLength = await page.evaluate(() => (window as any).__collectionPlugin.queuedPoints.length)
    expect(queueLength).toBe(0)
  })
})
