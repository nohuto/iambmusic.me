import { swapFunctions } from 'astro:transitions/client';

const catalogue = (doc: Document) =>
  doc.body?.querySelector(':scope > .playback [data-playables]')?.textContent;

document.addEventListener('astro:before-preparation', (event) => {
  const load = event.loader;
  event.loader = async () => {
    await load();
    if (
      !event.defaultPrevented &&
      catalogue(document) !== catalogue(event.newDocument)
    )
      event.preventDefault();
  };
});

document.addEventListener('astro:before-swap', (event) => {
  const incoming = event.newDocument;
  const playback = document.body.querySelector(':scope > .playback');
  const placeholder = incoming.body.querySelector(':scope > .playback');
  if (!playback || !placeholder) return;

  event.swap = () => {
    swapFunctions.deselectScripts(incoming);
    swapFunctions.swapRootAttributes(incoming);
    swapFunctions.swapHeadElements(incoming);

    const nodes = [...incoming.body.childNodes];
    const split = nodes.indexOf(placeholder);
    for (const node of [...document.body.childNodes]) {
      if (node !== playback) node.remove();
    }
    playback.before(...nodes.slice(0, split));
    playback.after(...nodes.slice(split + 1));
  };
});
