document.querySelectorAll('a[data-game-display]').forEach(link => {
  link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const popup = window.open(link.href, link.target, 'popup,width=1280,height=720');
    if (popup) {
      event.preventDefault();
      popup.focus();
    }
  });
});
