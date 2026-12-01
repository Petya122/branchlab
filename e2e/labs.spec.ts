import { expect, test, type Page } from '@playwright/test'

/**
 * WHY: the full stack in a real browser. The request goes browser -> nginx
 * (/api proxy, real CSP) -> Express API -> SQLite and back. In CI the
 * frontend and API run as the two production images on a private Docker
 * network, exactly like on the server; locally Playwright starts the API and
 * `vite preview` proxies /api to it.
 */

async function skipTour(page: Page) {
  await page.addInitScript(() => localStorage.setItem('branchlab_tutorial_seen', 'true'))
}

const graphHeader = (page: Page) => page.getByText(/commits • active:/)

async function runCommand(page: Page, cmd: string) {
  const input = page.getByPlaceholder(/git commit -m/)
  await input.fill(cmd)
  await input.press('Enter')
}

test('a saved lab opens for another visitor through its share link', async ({ page, browser }) => {
  // Unique per browser project and retry, so parallel runs never collide
  const name = `E2E ${test.info().project.name} ${Date.now()}`
  const branch = `feature/e2e-${Date.now()}`

  await skipTour(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Interactive Lab', exact: true }).click()
  await runCommand(page, `git checkout -b ${branch}`)
  await runCommand(page, 'git commit -m "feat: saved through the real API"')
  await expect(graphHeader(page)).toContainText(`active: ${branch}`)
  const savedGraph = await graphHeader(page).textContent()

  // CREATE
  await page.getByRole('button', { name: 'Open Saved Labs' }).click()
  const dialog = page.getByRole('dialog', { name: 'Saved Labs' })
  await dialog.getByLabel(/save the current lab/i).fill(name)
  await dialog.getByRole('button', { name: 'Save Lab' }).click()
  await expect(dialog.getByRole('status')).toHaveText(`Saved "${name}".`)

  // Share link (shown even where the clipboard is blocked)
  await dialog.getByRole('button', { name: `Copy link to ${name}` }).click()
  await expect(dialog.getByRole('status')).toContainText('?lab=')
  const link = (await dialog.getByRole('status').textContent())!.match(/https?:\/\/\S+\?lab=\w+/)![0]

  // READ: a different visitor (new browser context = no shared localStorage)
  const visitor = await browser.newContext()
  const other = await visitor.newPage()
  await skipTour(other)
  await other.goto(link)
  await expect(graphHeader(other)).toHaveText(savedGraph!)
  await runCommand(other, 'git log')
  await expect(other.locator('.terminal-body')).toContainText('feat: saved through the real API')
  await expect(other).toHaveURL(/\/$/) // ?lab= removed after loading
  // ...who cannot delete it: it is not in their list
  await other.getByRole('button', { name: 'Open Saved Labs' }).click()
  await expect(other.getByRole('dialog', { name: 'Saved Labs' }).getByText(name)).toBeHidden()
  await visitor.close()

  // UPDATE + DELETE by the owner
  await dialog.getByRole('button', { name: `Rename ${name}` }).click()
  await dialog.getByLabel(`New name for ${name}`).fill(`${name} v2`)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByRole('status')).toHaveText(`Renamed to "${name} v2".`)
  await dialog.getByRole('button', { name: `Delete ${name} v2` }).click()
  await dialog.getByRole('button', { name: `Confirm deleting ${name} v2` }).click()
  await expect(dialog.getByRole('status')).toHaveText(`Deleted "${name} v2".`)
  await expect(dialog.getByText(`${name} v2`, { exact: true })).toBeHidden()
})

test('the API is reached through nginx with security headers and no caching', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.status()).toBe(200)
  expect(await res.json()).toEqual({ status: 'ok' })
  expect(res.headers()['cache-control']).toBe('no-store')
  expect(res.headers()['x-powered-by']).toBeUndefined()
})
