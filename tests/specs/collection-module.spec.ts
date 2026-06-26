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
})
