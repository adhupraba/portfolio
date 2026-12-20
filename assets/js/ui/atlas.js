/**
 * Travel atlas UI: syncs the map pins, the ledger stops and the postcard wall.
 * Hovering or focusing a stop lights its marker on the atlas; activating it
 * opens the matching postcard in the existing lightbox.
 */
export function initAtlas(scene) {
  const root = document.querySelector('.atlas');
  if (!root) return;

  const stops = Array.from(root.querySelectorAll('[data-atlas-stop]'));
  const pins = Array.from(root.querySelectorAll('.atlas-pin'));
  const cards = Array.from(document.querySelectorAll('[data-lightbox]'));
  const cardByKey = new Map(cards.map((card) => [card.dataset.lightbox, card]));
  const controls = [...stops, ...pins];

  function setActive(index) {
    scene?.setActive?.(index);
    stops.forEach((stop) => {
      stop.classList.toggle('is-active', Number(stop.dataset.atlasStop) === index);
    });
  }

  function openPostcard(key) {
    const card = cardByKey.get(key);
    if (card) card.click();
  }

  for (const control of controls) {
    const index = Number(control.dataset.atlasStop ?? control.dataset.atlasPin);
    const key = control.dataset.atlasPostcard;
    control.addEventListener('pointerenter', () => setActive(index));
    control.addEventListener('pointerleave', () => setActive(-1));
    control.addEventListener('focus', () => setActive(index));
    control.addEventListener('blur', () => setActive(-1));
    control.addEventListener('click', () => openPostcard(key));
  }

  // Hovering or focusing a postcard also lights its pin on the map.
  cards.forEach((card, index) => {
    card.addEventListener('pointerenter', () => setActive(index));
    card.addEventListener('pointerleave', () => setActive(-1));
    card.addEventListener('focus', () => setActive(index));
    card.addEventListener('blur', () => setActive(-1));
  });
}
