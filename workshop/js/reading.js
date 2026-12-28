// A device preference only. Changing size must not rebuild a student's draft or play session.
(function () {
  const key = 'eco_bgw_large_text';
  const root = document.documentElement;
  const control = document.getElementById('large-text');
  function setLarge(on) {
    root.classList.toggle('large-text', on);
    control.setAttribute('aria-pressed', String(on));
  }
  try { setLarge(localStorage.getItem(key) === '1'); } catch (_) { setLarge(false); }
  control.onclick = function () {
    const on = !root.classList.contains('large-text');
    setLarge(on);
    try { localStorage.setItem(key, on ? '1' : '0'); } catch (_) { /* Private browsing */ }
  };
})();
