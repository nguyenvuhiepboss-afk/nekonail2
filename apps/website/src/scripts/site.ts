for (const dropdown of document.querySelectorAll<HTMLDetailsElement>('.header-dropdown')) {
  const trigger = dropdown.querySelector('summary');
  const panel = dropdown.querySelector<HTMLElement>('.dropdown-panel');
  if (!trigger || !panel) continue;

  const syncExpanded = () => {
    trigger.setAttribute('aria-expanded', String(dropdown.open));
    panel.inert = !dropdown.open;
  };
  syncExpanded();
  dropdown.addEventListener('toggle', syncExpanded);

  const closeWhenOutside = (event: Event) => {
    if (dropdown.open && !event.composedPath().includes(dropdown)) dropdown.open = false;
  };
  document.addEventListener('click', closeWhenOutside);
  document.addEventListener('focusin', closeWhenOutside);

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !dropdown.open || trigger.getClientRects().length === 0) return;
    event.preventDefault();
    dropdown.open = false;
    trigger.focus();
  });

  panel.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest('a[href]')) dropdown.open = false;
  });
}

for (const trigger of document.querySelectorAll<HTMLAnchorElement>('a[data-dialog]')) {
  const dialog = document.getElementById(trigger.dataset.dialog ?? '');
  if (!(dialog instanceof HTMLDialogElement) || typeof dialog.showModal !== 'function') continue;

  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', dialog.id);
  trigger.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const preview = dialog.querySelector<HTMLElement>('[data-selected-look]');
    const target = document.getElementById(trigger.hash.slice(1));
    const source = target?.hasAttribute('data-look-source') ? target : null;
    const selectedImage = source?.querySelector('img');
    const selectedName = source?.querySelector('strong');
    if (preview) {
      preview.hidden = !selectedImage;
      if (selectedImage && selectedName) {
        const thumbnail = preview.querySelector('img');
        const name = preview.querySelector('[data-look-name]');
           if (thumbnail && name) {
          thumbnail.src = selectedImage.src;
          name.textContent = selectedName.textContent;
        }
      }
    }
    event.preventDefault();
    dialog.showModal();
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-dialog-close]')) {
  button.addEventListener('click', () => button.closest('dialog')?.close());
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-address]')) {
  if (!navigator.clipboard?.writeText) continue;

  button.hidden = false;
  button.addEventListener('click', async () => {
    const status = document.querySelector<HTMLElement>('[data-copy-status]');
    try {
      await navigator.clipboard.writeText(button.dataset.copyAddress ?? '');
      if (status) status.textContent = 'Đã sao chép địa chỉ.';
    } catch {
      if (status) status.textContent = 'Hãy chọn địa chỉ trên trang để sao chép.';
    }
    if (status) status.hidden = false;
  });
}
