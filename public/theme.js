// Sets the chosen theme before the first paint, so a dark app never flashes light while its code
// loads. A file of its own because the Content-Security-Policy allows no inline script. The key and
// the colors are those of src/core/layout/theme.ts.
;(() => {
  let theme = 'light'
  try {
    if (localStorage.getItem('uangku.theme') === 'dark') theme = 'dark'
  } catch {
    // Blocked site data: stay light.
  }
  document.documentElement.dataset.theme = theme
  const color = theme === 'dark' ? '#101417' : '#f7f8fc'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
})()
