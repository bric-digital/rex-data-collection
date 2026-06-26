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
