export const $ = (id) => document.getElementById(id);
export const say = (node, text) => { if (node.textContent !== text) node.textContent = text; };
export const show = (node, on) => { if (node.hidden === on) node.hidden = !on; };
