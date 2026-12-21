AppUIDemos.register({global: 'AppUIHoverPreview', name: 'Image hover preview',
  what: 'Hover or focus a link to load a small image preview.',
  demo(host) {
    const button = document.createElement('button'); button.textContent = 'Preview image'; host.append(button);
    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
    canvas.getContext('2d').fillRect(0, 0, 160, 90);
    return AppUIHoverPreview.create({host, selector: 'button', load: async () => ({src: canvas.toDataURL('image/png'), alt: 'Demo image'})});
  }
});
