'use strict';
/* Data: category -> lists -> items. Lists and items each have a score: a number from 0 to 10, or null while unrated. */

let state = { version: 0, categories: [] };
const ui = { tab: 'all', view: 'lists', open: new Set(), catId: null };
const app = document.getElementById('app');
const layer = document.getElementById('layer');

const TABS = [
  ['all', 'All', () => true],
  ['great', 'Grails 9+', (i) => i.score !== null && i.score >= 9],
  ['good', 'Great 7–9', (i) => i.score !== null && i.score >= 7 && i.score < 9],
  ['mid', 'Mid 5–7', (i) => i.score !== null && i.score >= 5 && i.score < 7],
  ['low', 'Below 5', (i) => i.score !== null && i.score < 5],
  ['unrated', 'Unrated', (i) => i.score === null],
];

/* ---------- storage ---------- */

let saving = Promise.resolve();
let stale = false;
let dirty = 0;

function save() {
  dirty++;
  saving = saving.then(async () => {
    if (stale) return;
    const res = await fetch('/api/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state),
    });
    if (res.status === 409) {
      stale = true;
      toast('Changed in another tab. Refresh the page.', true);
      return;
    }
    if (!res.ok) throw new Error(res.status);
    state.version = (await res.json()).version;
    dirty--;
  }).catch(() => toast('Could not save. Is the server running?', true));
}

window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

async function uploadBlob(blob) {
  const res = await fetch('/api/upload', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
  if (!res.ok) throw new Error('Upload failed');
  return (await res.json()).url;
}

// Shrinks a picked picture to at most 600px before uploading it.
async function uploadImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return uploadBlob(await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.86)));
}

/* ---------- helpers ---------- */

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// The final multiply spreads apart names that differ by one character, such as consecutive years.
const hue = (s) => ([...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7) * 47) % 360;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const imageUrl = (u) => (/^\/images\/[\w.-]+$/.test(u || '') ? u : '');

// Returns a number from 0 to 10, null for blank, or undefined when the text is not a valid score.
function parseScore(text) {
  const t = String(text ?? '').trim().replace(',', '.');
  if (!t) return null;
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return undefined;
  const n = Number(t);
  return n <= 10 ? n : undefined;
}

const showScore = (n) => (n === null ? '' : String(n));
// The list's own rating, set by hand and independent of its items. Older data has none.
const listScore = (l) => l.score ?? null;
const average = (items) => {
  const rated = items.filter((i) => i.score !== null);
  return rated.length ? (rated.reduce((a, i) => a + i.score, 0) / rated.length).toFixed(2) : '–';
};
const ranked = (items) => [...items].sort((a, b) =>
  (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name, undefined, { numeric: true }));

// Equal scores share a rank. Computed over the whole set, so filtering keeps real positions.
function ranks(items) {
  const map = new Map();
  let prev, rank = 0;
  ranked(items).forEach((item, n) => {
    if (item.score === null) return;
    if (item.score !== prev) { rank = n + 1; prev = item.score; }
    map.set(item.id, rank);
  });
  return map;
}

const category = () => state.categories.find((c) => c.id === ui.catId);
const allItems = (cat) => cat.lists.flatMap((l) => l.items);
const findList = (id) => category().lists.find((l) => l.id === id);
function findItem(id) {
  for (const list of category().lists) {
    const item = list.items.find((i) => i.id === id);
    if (item) return { item, list };
  }
  return null;
}

function art(thing) {
  const words = thing.name.trim().split(/\s+/);
  const last = words.length > 1 ? words[words.length - 1] : '';
  const initials = (words[0][0] || '?') + (/^\d+$/.test(last) ? last.slice(-2) : last.slice(0, 1));
  const img = imageUrl(thing.image);
  return `<div class="art" style="--h:${hue(thing.name)}">${img ? `<img src="${img}" alt="">` : esc(initials.toUpperCase())}</div>`;
}

let toastTimer;
function toast(message, sticky) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = 'show';
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => (el.className = ''), 2500);
}

/* ---------- views ---------- */

function render() {
  const focus = document.activeElement?.dataset?.focus;
  const catId = location.hash.match(/^#\/c\/(\w+)/)?.[1];
  if (catId !== ui.catId) Object.assign(ui, { catId, tab: 'all', view: 'lists', open: new Set() });
  const cat = category();
  app.innerHTML = cat ? categoryView(cat) : homeView();
  document.title = cat ? `${cat.name} · RankAnything` : 'RankAnything';
  if (focus) app.querySelector(`[data-focus="${focus}"]`)?.focus({ preventScroll: true });
}

function homeView() {
  const tiles = state.categories.map((c) => `
    <a class="tile" href="#/c/${c.id}">${art(c)}<b>${esc(c.name)}</b>
      <small>${plural(c.lists.length, 'list')} · ${plural(allItems(c).length, 'item')}</small></a>`).join('');
  return `<div class="glow"></div>
    <header class="topbar"><a class="logo" href="#/">RankAnything</a></header>
    <div class="page">
      <div class="page-head"><h2>Your rankings</h2>
        <div class="actions">
          <button class="btn" data-act="import">Import</button>
          <button class="btn primary" data-act="add-category">+ New Category</button>
        </div></div>
      ${tiles ? `<div class="grid">${tiles}</div>` : `<div class="empty"><h3>Nothing to rank yet</h3>
        <p>Make a category such as “Christmas”, then add lists like “Christmas 2025” inside it.</p>
        <button class="btn primary" data-act="add-category">+ New Category</button></div>`}
    </div>`;
}

function categoryView(cat) {
  const items = allItems(cat);
  const match = TABS.find((t) => t[0] === ui.tab)[2];
  const tabs = TABS.map(([key, label, test]) =>
    `<button class="tab ${ui.tab === key ? 'active' : ''}" data-act="tab" data-id="${key}">${label}<small>${items.filter(test).length}</small></button>`).join('');

  let body;
  if (!cat.lists.length) {
    body = `<div class="empty"><h3>No lists yet</h3><p>Add one, such as “${esc(cat.name)} 2026”.</p>
      <button class="btn primary" data-act="add-list">+ Add List</button></div>`;
  } else if (ui.view === 'overall') {
    const rank = ranks(items);
    const rows = ranked(items).filter(match).map((i) => itemRow(i, rank, findItem(i.id).list.name)).join('');
    body = rows ? `<div class="card"><div class="card-body">${rows}</div></div>` : `<div class="empty">Nothing here yet.</div>`;
  } else {
    body = cat.lists.map((l) => listCard(l, match)).join('');
  }

  return `<div class="glow" style="--hue:${hue(cat.name)}"></div>
    <header class="topbar"><a class="logo" href="#/">← RankAnything</a></header>
    <section class="hero">${art(cat)}
      <div>
        <div class="kicker">Ranking archive</div>
        <h1>${esc(cat.name)}</h1>
        <div class="stats">
          <div><b>${items.length}</b><span>Total items</span></div>
          <div><b>${cat.lists.length}</b><span>Lists</span></div>
          <div><b>${average(items)}</b><span>Average</span></div>
        </div>
        <div class="actions">
          <button class="btn primary" data-act="add-list">+ Add List</button>
          <button class="btn" data-act="add-item">+ Add Item</button>
          <button class="btn" data-act="batch">Batch Add</button>
          <button class="btn" data-act="import">Import</button>
          <button class="btn" data-act="export">Export</button>
          <button class="btn" data-act="edit-category">Edit Category</button>
        </div>
      </div>
    </section>
    <nav class="tabs">${tabs}
      <button class="tab spacer ${ui.view === 'lists' ? 'active' : ''}" data-act="view" data-id="lists">By list</button>
      <button class="tab ${ui.view === 'overall' ? 'active' : ''}" data-act="view" data-id="overall">Combined</button>
    </nav>
    <div class="page">${body}</div>`;
}

function listCard(list, match) {
  const open = ui.open.has(list.id);
  const rank = ranks(list.items);
  const score = listScore(list);
  const place = ranks(category().lists.map((l) => ({ id: l.id, name: l.name, score: listScore(l) }))).get(list.id);
  const top = ranked(list.items)[0];
  const best = top && top.score !== null ? ` · top: ${esc(top.name)}` : '';
  let body = '';
  if (open) {
    const rows = ranked(list.items).filter(match).map((i) => itemRow(i, rank)).join('');
    body = `<div class="card-body">${rows || `<div class="empty">${list.items.length ? 'Nothing in this filter.' : 'No items yet.'}</div>`}
      <div class="card-foot actions">
        <button class="btn" data-act="add-item" data-id="${list.id}">+ Add Item</button>
        <button class="btn" data-act="batch" data-id="${list.id}">Batch Add</button>
      </div></div>`;
  }
  return `<article class="card ${open ? 'open' : ''}">
    <div class="card-head" data-act="toggle" data-id="${list.id}">
      ${art(list)}
      <div class="grow"><h3>${esc(list.name)}</h3>
        <div class="sub">${place ? `<b class="r${place}">#${place} list</b> · ` : ''}${plural(list.items.length, 'item')} · avg ${average(list.items)}${best}</div></div>
      <label class="list-score"><span>Overall</span>
        <input class="score" type="text" inputmode="decimal" value="${showScore(score)}" placeholder="–" data-list-score="${list.id}" data-focus="l-${list.id}" aria-label="Overall rating for ${esc(list.name)}">
      </label>
      <button class="icon-btn" data-act="list-menu" data-id="${list.id}" aria-label="List options">⋮</button>
      <button class="icon-btn chev" data-focus="chev-${list.id}" aria-label="Show items" aria-expanded="${open}">⌄</button>
    </div>${body}</article>`;
}

function itemRow(item, rank, listName) {
  const r = rank.get(item.id);
  const sub = [listName, item.notes].filter(Boolean).join(' · ');
  const s = item.score;
  return `<div class="row">
    <span class="rank r${r}">${r ?? '–'}</span>
    ${art(item)}
    <div class="name"><b>${esc(item.name)}</b><small>${esc(sub)}</small></div>
    <div class="bar">${s === null ? '' : `<i style="width:${s * 10}%;background:hsl(${s * 12} 70% 55%)"></i>`}</div>
    <input class="score" type="text" inputmode="decimal" value="${showScore(s)}" placeholder="–" data-score="${item.id}" data-focus="s-${item.id}" aria-label="Score for ${esc(item.name)}">
    <button class="icon-btn" data-act="item-menu" data-id="${item.id}" aria-label="Item options">⋮</button>
  </div>`;
}

/* ---------- menus & forms ---------- */

const closeMenu = () => document.querySelector('.menu')?.remove();

function openMenu(anchor, entries) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu';
  for (const [label, run, cls] of entries) {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = cls || '';
    b.onclick = () => { closeMenu(); run(); };
    menu.append(b);
  }
  layer.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, r.right - menu.offsetWidth) + 'px';
  menu.style.top = Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8) + 'px';
}

// fields: [name, label, type, value, options]. onSave returns false to keep the dialog open.
function openForm(title, fields, onSave) {
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `<form><h3>${esc(title)}</h3>${fields.map(([name, label, type, value, options]) => {
    let input;
    if (type === 'textarea') input = `<textarea name="${name}">${esc(value)}</textarea>`;
    else if (type === 'select') input = `<select name="${name}">${options.map(([v, t]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    else if (type === 'file') input = `<input type="file" name="${name}" accept="image/png,image/jpeg,image/webp,image/gif">`;
    else input = `<input type="text" name="${name}" value="${esc(value)}" autocomplete="off">`;
    return `<label>${esc(label)}${input}</label>`;
  }).join('')}
    <footer><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary">Save</button></footer></form>`;
  layer.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('[data-cancel]').onclick = () => dlg.close();
  dlg.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const button = e.target.querySelector('.primary');
    button.disabled = true;
    try {
      const values = Object.fromEntries(new FormData(e.target));
      if (values.image instanceof File) values.image = values.image.size ? await uploadImage(values.image) : null;
      if (await onSave(values) !== false) { dlg.close(); save(); render(); }
    } catch (err) {
      console.error(err);
      toast('That did not work. Is the file an image?');
    }
    button.disabled = false;
  };
  dlg.showModal();
}

function nameForm(title, thing, onSave) {
  openForm(title, [
    ['name', 'Name', 'text', thing?.name],
    ['image', thing?.image ? 'Replace picture' : 'Picture (optional)', 'file'],
  ], ({ name, image }) => {
    if (!name.trim()) { toast('It needs a name'); return false; }
    onSave({ name: name.trim(), ...(image && { image }) });
  });
}

const listField = (value) => ['listId', 'List', 'select', value, category().lists.map((l) => [l.id, l.name])];

function itemForm(found, listId) {
  if (!category().lists.length) return toast('Add a list first');
  const item = found?.item;
  openForm(item ? 'Edit item' : 'Add item', [
    ['name', 'Name', 'text', item?.name],
    ['score', 'Score, 0 to 10 (blank = unrated)', 'text', item ? showScore(item.score) : ''],
    listField(found?.list.id || listId || category().lists[0].id),
    ['notes', 'Notes', 'textarea', item?.notes],
    ['image', item?.image ? 'Replace picture' : 'Picture (optional)', 'file'],
  ], (v) => {
    const score = parseScore(v.score);
    if (!v.name.trim()) { toast('It needs a name'); return false; }
    if (score === undefined) { toast('Score must be a number from 0 to 10'); return false; }
    const next = { ...(item || { id: uid() }), name: v.name.trim(), score, notes: v.notes.trim(), ...(v.image && { image: v.image }) };
    if (item && found.list.id === v.listId) Object.assign(item, next);
    else {
      if (item) found.list.items = found.list.items.filter((i) => i !== item);
      findList(v.listId).items.push(next);
    }
    ui.open.add(v.listId);
  });
}

// "Name | 8.5", "Name - 8.5" or just "Name", one per line.
function parseLine(line) {
  const m = line.match(/^(.*?)\s*(?:\||\s[-–—]\s|\t)\s*([\d.,]+)\s*$/);
  const score = m ? parseScore(m[2]) : null;
  return m && m[1] && score !== undefined ? { name: m[1], score } : { name: line, score: null };
}

function batchForm(listId) {
  if (!category().lists.length) return toast('Add a list first');
  openForm('Batch add', [
    listField(listId || category().lists[0].id),
    ['lines', 'One per line, score optional: “Die Hard | 8.75”', 'textarea', ''],
  ], (v) => {
    const added = v.lines.split('\n').map((l) => l.trim()).filter(Boolean)
      .map((l) => ({ id: uid(), notes: '', ...parseLine(l) }));
    if (!added.length) { toast('Nothing to add'); return false; }
    findList(v.listId).items.push(...added);
    ui.open.add(v.listId);
  });
}

/* ---------- import & export ---------- */

async function toDataUrl(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const blob = await res.blob();
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

async function exportCategory(cat) {
  const copy = structuredClone(cat);
  for (const thing of [copy, ...copy.lists, ...allItems(copy)]) {
    if (imageUrl(thing.image)) thing.image = await toDataUrl(thing.image);
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ rankanything: 1, category: copy })], { type: 'application/json' }));
  a.download = `${cat.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'ranking'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Imported files are untrusted: only known fields are kept, and ids are always fresh.
async function importCategory(data) {
  if (data?.rankanything !== 1 || !Array.isArray(data.category?.lists)) throw new Error('Not an export');
  const clean = async (thing) => {
    const out = { id: uid(), name: String(thing.name || '').trim() || 'Untitled' };
    if (/^data:image\/(png|jpeg|webp|gif);base64,/.test(thing.image || '')) {
      out.image = await uploadBlob(await (await fetch(thing.image)).blob());
    }
    return out;
  };
  const cat = { ...(await clean(data.category)), lists: [] };
  for (const l of data.category.lists) {
    const list = { ...(await clean(l)), score: parseScore(l.score) ?? null, items: [] };
    for (const i of l.items || []) {
      list.items.push({ ...(await clean(i)), score: parseScore(i.score) ?? null, notes: String(i.notes || '') });
    }
    cat.lists.push(list);
  }
  return cat;
}

function importFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    try {
      const cat = await importCategory(JSON.parse(await input.files[0].text()));
      state.categories.push(cat);
      save();
      location.hash = `#/c/${cat.id}`;
      toast('Imported');
    } catch (err) {
      console.error(err);
      toast('That is not a RankAnything export');
    }
  };
  input.click();
}

/* ---------- events ---------- */

function remove(message, run) {
  if (!confirm(message)) return;
  run();
  save();
  render();
}

const actions = {
  'add-category': () => nameForm('New category', null, (v) => {
    const cat = { id: uid(), lists: [], ...v };
    state.categories.push(cat);
    location.hash = `#/c/${cat.id}`;
  }),
  'edit-category': () => {
    const cat = category();
    openMenu(app.querySelector('[data-act="edit-category"]'), [
      ['Rename or change picture', () => nameForm('Edit category', cat, (v) => Object.assign(cat, v))],
      ['Delete category', () => remove(`Delete “${cat.name}” and everything in it?`, () => {
        state.categories = state.categories.filter((c) => c !== cat);
        location.hash = '#/';
      }), 'danger'],
    ]);
  },
  'add-list': () => nameForm('New list', null, (v) => category().lists.push({ id: uid(), items: [], ...v })),
  'add-item': (id) => itemForm(null, id),
  batch: (id) => batchForm(id),
  import: importFile,
  export: () => exportCategory(category()),
  tab: (id) => {
    ui.tab = id;
    // Filtering is pointless with every list closed, so open the ones that have matches.
    const test = TABS.find((t) => t[0] === id)[2];
    if (id !== 'all') ui.open = new Set(category().lists.filter((l) => l.items.some(test)).map((l) => l.id));
    render();
  },
  view: (id) => { ui.view = id; render(); },
  toggle: (id) => { if (!ui.open.delete(id)) ui.open.add(id); render(); },
  'list-menu': (id, el) => {
    const list = findList(id);
    const lists = category().lists;
    const move = (by) => {
      const n = lists.indexOf(list);
      if (!lists[n + by]) return;
      [lists[n], lists[n + by]] = [lists[n + by], lists[n]];
      save();
      render();
    };
    openMenu(el, [
      ['Rename or change picture', () => nameForm('Edit list', list, (v) => Object.assign(list, v))],
      ['Move up', () => move(-1)],
      ['Move down', () => move(1)],
      ['Delete list', () => remove(`Delete “${list.name}” and its ${plural(list.items.length, 'item')}?`, () => {
        category().lists = lists.filter((l) => l !== list);
      }), 'danger'],
    ]);
  },
  'item-menu': (id, el) => {
    const found = findItem(id);
    openMenu(el, [
      ['Edit', () => itemForm(found)],
      ['Delete', () => remove(`Delete “${found.item.name}”?`, () => {
        found.list.items = found.list.items.filter((i) => i !== found.item);
      }), 'danger'],
    ]);
  },
};

document.addEventListener('click', (e) => {
  if (e.target.closest('.menu')) return;
  closeMenu();
  if (e.target.closest('.list-score')) return;
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el.dataset.id, el);
});

app.addEventListener('change', (e) => {
  const { score: itemId, listScore: listId } = e.target.dataset;
  if (!itemId && !listId) return;
  const target = listId ? findList(listId) : findItem(itemId).item;
  const score = parseScore(e.target.value);
  if (score === undefined) {
    e.target.value = showScore(target.score ?? null);
    return toast('Score must be a number from 0 to 10');
  }
  target.score = score;
  save();
  // Wait for focus to land on its next target before redrawing, so Tab and clicks keep working.
  setTimeout(render);
});

app.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input.score')) e.target.blur();
});

window.addEventListener('hashchange', () => { closeMenu(); render(); scrollTo(0, 0); });

fetch('/api/state')
  .then((res) => { if (!res.ok) throw new Error(res.status); return res.json(); })
  .then((data) => { state = data; render(); })
  .catch(() => (app.innerHTML = '<div class="empty"><h3>Could not load your rankings</h3><p>Check the server window for errors.</p></div>'));
