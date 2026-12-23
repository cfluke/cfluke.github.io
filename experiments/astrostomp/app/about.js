// Independent About dialog controls

document.addEventListener('DOMContentLoaded', () => {
  const dialog = document.getElementById('astrostomp-about');
  const openButton = document.getElementById('astrostomp-about-open');
  const closeButton = document.getElementById('astrostomp-about-close');

  if (!dialog || !openButton || !closeButton) {
    console.error('AstroStomp About elements not found');
    return;
  }

  openButton.addEventListener('click', () => {
    if (!dialog.open) dialog.showModal();
  });

  closeButton.addEventListener('click', () => {
    dialog.close();
  });

  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;

    const rect = dialog.getBoundingClientRect();

    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      dialog.close();
    }
  });
});
