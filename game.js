'use strict';
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-do="new"], [data-do="continue"]')) dispatchEvent(new CustomEvent('portfolio:game-start'));
}, true);
const ending = document.getElementById('end');
new MutationObserver(() => {
  if (!ending.hidden) dispatchEvent(new CustomEvent('portfolio:game-complete'));
}).observe(ending, { attributes: true, attributeFilter: ['hidden'] });
