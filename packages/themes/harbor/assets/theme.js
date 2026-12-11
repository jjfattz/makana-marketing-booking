/* Harbor 2.4 · small enhancements. The site works without JavaScript. */
(() => {
  const toggle = document.querySelector('[data-menu-toggle]');
  const menu = document.querySelector('[data-mobile-menu]');
  if (toggle && menu) {
    toggle.addEventListener('click', () => {
      const open = menu.hidden;
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      document.body.classList.toggle('menu-open', open);
    });
  }
  // Only one FAQ answer open at a time within a list.
  document.querySelectorAll('.faq').forEach((list) => {
    list.addEventListener('toggle', (e) => {
      if (!e.target.open) return;
      list.querySelectorAll('details[open]').forEach((d) => d !== e.target && (d.open = false));
    }, true);
  });
  // Forms post in the background and show a thank-you.
  document.querySelectorAll('form[data-makana-form]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = form.querySelector('[type="submit"]');
      if (button) button.disabled = true;
      try {
        const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { accept: 'application/json' } });
        if (!res.ok) throw new Error(String(res.status));
        form.innerHTML = '<p class="form-thanks" role="status">' + (form.dataset.thanks || 'Thanks! We’ll be in touch soon.') + '</p>';
      } catch {
        if (button) button.disabled = false;
        form.insertAdjacentHTML('beforeend', '<p class="form-error" role="alert">That didn’t send. Please try again.</p>');
      }
    });
  });
})();
