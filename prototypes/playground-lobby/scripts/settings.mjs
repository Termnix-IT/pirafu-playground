// Works the lobby's settings as a visitor does. Shared by the scripts that drive the lobby (check.mjs, soak.mjs,
// browsers.mjs), so that a control that changes its kind is followed in one place.

// The settings are spread over tabs: the tab that holds a control is opened before the control is used. (The sheet is
// drawn a moment after the address changes, and a closed one keeps what it last showed: it is waited for.)
export async function openTabOf(page, selector) {
  await page.waitForFunction((sel) => !document.getElementById('sheet').hidden && document.querySelector(sel), selector, { polling: 50 })
  await page.evaluate((sel) => { const panel = document.querySelector(sel).closest('[role="tabpanel"]'); if (panel?.hidden) document.getElementById(panel.getAttribute('aria-labelledby')).click() }, selector)
}

// A choice of a few is a row of radio buttons; one of two is a switch.
export async function choose(page, name, value) {
  await openTabOf(page, `input[name="${name}"]`)
  const flip = page.locator(`input[name="${name}"][role="switch"]`)
  if (await flip.count()) await flip.setChecked(value === 'on', { force: true })
  else await page.locator(`input[name="${name}"][value="${value}"]`).check({ force: true })
}
