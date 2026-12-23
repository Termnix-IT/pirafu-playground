// Works the lobby's settings as a visitor does. Shared by the scripts that drive the lobby (check.mjs, soak.mjs,
// browsers.mjs), so that a control that changes its kind is followed in one place.

// The settings are spread over tabs: the tab that holds a control is opened before the control is used.
export const openTabOf = (page, selector) => page.evaluate((sel) => { const panel = document.querySelector(sel).closest('[role="tabpanel"]'); if (panel?.hidden) document.getElementById(panel.getAttribute('aria-labelledby')).click() }, selector)

// A choice of a few is a row of radio buttons; one of two is a switch.
export async function choose(page, name, value) {
  const flip = page.locator(`input[name="${name}"][role="switch"]`)
  if (await flip.count()) { await openTabOf(page, `input[name="${name}"]`); await flip.setChecked(value === 'on', { force: true }); return }
  const sel = `input[name="${name}"][value="${value}"]`
  await openTabOf(page, sel)
  await page.locator(sel).check({ force: true })
}
