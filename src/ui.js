/**
 * ui.js — interfaz de usuario y estado de la aplicación
 *
 * Conecta los controles HTML con los módulos de embeddings, reducción y escena.
 * Mantiene el estado central: lista de frases con sus embeddings y coordenadas UMAP.
 *
 * Flujo de datos:
 *   Frase de texto
 *     → embedder.embed()   → Float32Array (384 dims)
 *     → reducer.reduceTo3D() → coordenadas [x,y,z]
 *     → scene.updateSpheres() → visualización 3D
 *
 * Para búsqueda:
 *   Query de texto
 *     → embedder.embed()   → Float32Array
 *     → search.rankByQuery() → lista ordenada por similitud
 *     → scene.showQuerySphere() + renderResults()
 */
import { gsap } from 'gsap';
import { embed } from './embedder.js';
import { reduceTo3D, pcaTo3D } from './reducer.js';
import { cosineSimilarity } from './search.js';
import {
  updateSpheres,
  updateLines,
  deleteSphere,
  showQuerySphere,
  removeQuerySphere,
  toggleGridXZ,
  toggleGridXY,
  toggleGridYZ,
  setSphereVisible,
  focusSphere,
} from './scene.js';

// ─── Paleta de colores ──────────────────────────────────────────────────────

// 20 colores vibrantes para las esferas — cicla si hay más de 20 frases
const COLORS = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7',
  '#DDA0DD', '#98FB98', '#FFA07A', '#87CEEB', '#F0E68C',
  '#FF69B4', '#00CED1', '#FFD700', '#ADFF2F', '#FF4500',
  '#9370DB', '#3CB371', '#FF6347', '#4169E1', '#DC143C',
];

// ─── Frases de ejemplo ──────────────────────────────────────────────────────

// 15 frases en 5 temáticas para demostrar que UMAP agrupa por significado
const INITIAL_PHRASES = [
  // Animales
  'El perro ladra en el jardín',
  'El gato duerme en el sofá',
  'El águila vuela sobre las montañas',
  // Tecnología e IA
  'La inteligencia artificial transforma la industria',
  'El aprendizaje automático analiza grandes cantidades de datos',
  'Las redes neuronales imitan el funcionamiento del cerebro',
  // Comida
  'La paella valenciana lleva azafrán y mariscos',
  'El chocolate negro contiene antioxidantes beneficiosos',
  'La pizza napolitana usa mozzarella fresca y tomate',
  // Deporte
  'El fútbol es el deporte más popular del mundo',
  'Correr regularmente mejora la salud cardiovascular',
  'El baloncesto requiere coordinación y velocidad',
  // Ciencia
  'El ADN contiene la información genética de los organismos',
  'La gravedad curva el espacio-tiempo según Einstein',
  'Los átomos se combinan para formar todas las moléculas',
];

// ─── Estado de la aplicación ────────────────────────────────────────────────

// Cada entrada: { text, color, embedding: Float32Array, enabled: boolean }
let phrases = [];
let currentCoords = null; // number[][] | null — coordenadas UMAP actuales
let colorIndex = 0;
let lastQuery = null;       // última query de búsqueda (texto)
let lastQueryVec = null;    // embedding de la última query (Float32Array)
let reductionMethod = 'umap'; // 'umap' | 'pca'

// ─── Inicialización ─────────────────────────────────────────────────────────

/**
 * Conecta todos los eventos DOM. Llamado en main.js antes de cargar el modelo.
 */
export function initUI() {
  const addInput = document.getElementById('add-input');
  const addBtn = document.getElementById('add-btn');
  const searchInput = document.getElementById('search-input');
  const searchBtn = document.getElementById('search-btn');

  // Añadir frase
  addBtn.addEventListener('click', () => {
    handleAddPhrase(addInput.value.trim());
  });
  addInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') handleAddPhrase(addInput.value.trim());
  });
  addInput.addEventListener('input', () => {
    addBtn.disabled = addInput.value.trim().length === 0;
  });

  // Búsqueda semántica
  searchBtn.addEventListener('click', () => {
    handleSearch(searchInput.value.trim());
  });
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') handleSearch(searchInput.value.trim());
  });
  searchInput.addEventListener('input', () => {
    searchBtn.disabled = searchInput.value.trim().length === 0;
    if (searchInput.value.trim().length === 0) {
      removeQuerySphere();
      document.getElementById('results-list').innerHTML = '';
      lastQuery = null;
      lastQueryVec = null;
    }
  });

  // Grid toggles (XZ visible por defecto → active; XY e YZ ocultos)
  [
    { id: 'grid-btn-xz', fn: toggleGridXZ, initial: true  },
    { id: 'grid-btn-xy', fn: toggleGridXY, initial: false },
    { id: 'grid-btn-yz', fn: toggleGridYZ, initial: false },
  ].forEach(({ id, fn, initial }) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.toggle('active', initial);
    btn.addEventListener('click', () => btn.classList.toggle('active', fn()));
  });

  // Seleccionar / deseleccionar todas las frases
  document.getElementById('toggle-all-btn')?.addEventListener('click', toggleAll);

  // Selector UMAP / PCA
  ['umap', 'pca'].forEach(method => {
    document.getElementById(`method-${method}`)?.addEventListener('click', async () => {
      if (reductionMethod === method) return;
      reductionMethod = method;
      document.querySelectorAll('.method-btn').forEach(b => b.classList.remove('active'));
      document.getElementById(`method-${method}`)?.classList.add('active');
      await rebuildScene();
    });
  });

  // Paneles colapsables en móvil
  document.querySelectorAll('.panel-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.closest('.panel').classList.toggle('collapsed');
    });
  });
}

// ─── Carga inicial ──────────────────────────────────────────────────────────

/**
 * Genera embeddings para todas las frases de ejemplo y actualiza la escena.
 * Llamado desde main.js después de que el modelo esté listo.
 */
export async function loadInitialPhrases() {
  for (const text of INITIAL_PHRASES) {
    const embedding = await embed(text);
    phrases.push({ text, color: COLORS[colorIndex % COLORS.length], embedding, enabled: true });
    colorIndex++;
  }
  await rebuildScene();
}

// ─── Gestión de frases ──────────────────────────────────────────────────────

async function handleAddPhrase(text) {
  if (!text) return;

  const addInput = document.getElementById('add-input');
  const addBtn = document.getElementById('add-btn');
  addInput.value = '';
  addBtn.disabled = true;
  setGlobalLoading(true);

  try {
    const embedding = await embed(text);
    const newIndex = phrases.length;
    phrases.push({ text, color: COLORS[colorIndex % COLORS.length], embedding, enabled: true });
    colorIndex++;
    await rebuildScene(newIndex);
  } catch (err) {
    console.error('Error al generar embedding:', err);
    showToast('Error al procesar la frase. Revisa la consola.');
  } finally {
    setGlobalLoading(false);
  }
}

async function deletePhrase(index) {
  phrases.splice(index, 1);

  if (phrases.length === 0) {
    deleteSphere(index, [], null);
    updateLines([], null);
    currentCoords = null;
    renderPhraseList();
    removeQuerySphere();
    document.getElementById('results-list').innerHTML = '';
    lastQuery = null;
    lastQueryVec = null;
    showSceneMessage('Añade frases para comenzar');
    return;
  }

  const embeddings = phrases.map(p => p.embedding);
  const reducer = reductionMethod === 'pca' ? pcaTo3D : reduceTo3D;
  const { coords, valid, reason } = reducer(embeddings);
  currentCoords = valid ? coords : null;
  if (!valid) showSceneMessage(reason); else hideSceneMessage();

  deleteSphere(index, phrases, currentCoords);
  updateLines(phrases, currentCoords);
  renderPhraseList();
  await refreshQuerySphere();
}

/** Actualiza visibilidad de una frase sin re-renderizar toda la lista */
function togglePhrase(index) {
  const enabled = !phrases[index].enabled;
  phrases[index].enabled = enabled;
  setSphereVisible(index, enabled);

  const item = document.getElementById('phrase-list').children[index];
  if (item) {
    item.classList.toggle('disabled', !enabled);
    const btn = item.querySelector('.toggle-btn');
    if (btn) { btn.textContent = enabled ? '●' : '○'; btn.title = enabled ? 'Ocultar' : 'Mostrar'; }
  }
  updateLines(phrases, currentCoords);
  updateToggleAllBtn();
  refreshQuerySphere();
}

/** Activa o desactiva todas las frases a la vez */
function toggleAll() {
  const allEnabled = phrases.every(p => p.enabled !== false);
  const newState = !allEnabled;
  phrases.forEach((p, i) => {
    p.enabled = newState;
    setSphereVisible(i, newState);
  });

  const items = document.getElementById('phrase-list').children;
  Array.from(items).forEach((item, i) => {
    item.classList.toggle('disabled', !newState);
    const btn = item.querySelector('.toggle-btn');
    if (btn) { btn.textContent = newState ? '●' : '○'; btn.title = newState ? 'Ocultar' : 'Mostrar'; }
  });
  updateLines(phrases, currentCoords);
  updateToggleAllBtn();
  refreshQuerySphere();
}

function updateToggleAllBtn() {
  const btn = document.getElementById('toggle-all-btn');
  if (!btn) return;
  const allEnabled = phrases.length > 0 && phrases.every(p => p.enabled !== false);
  btn.textContent = allEnabled ? '●' : '○';
  btn.title = allEnabled ? 'Deseleccionar todas' : 'Seleccionar todas';
}

/**
 * Rehace la búsqueda con la última query y actualiza la esfera blanca.
 * No re-embeds: reutiliza el vector cacheado. No-op si no hay query activa.
 */
async function refreshQuerySphere() {
  if (!lastQueryVec || phrases.length === 0) return;
  const enabledAny = phrases.some(p => p.enabled !== false);
  if (!enabledAny) {
    removeQuerySphere();
    document.getElementById('results-list').innerHTML = '';
    return;
  }
  const results = phrases
    .map((p, i) => ({ text: p.text, score: cosineSimilarity(lastQueryVec, p.embedding), index: i }))
    .filter(r => phrases[r.index].enabled !== false)
    .sort((a, b) => b.score - a.score);
  renderResults(results);
  showQuerySphere(currentCoords, results, phrases.length);
}

/**
 * Recalcula UMAP y actualiza la escena.
 * @param {number} newIndex — si >= 0, solo anima la esfera nueva (modo incremental)
 */
async function rebuildScene(newIndex = -1) {
  renderPhraseList(newIndex);

  if (phrases.length === 0) {
    updateSpheres([], null);
    updateLines([], null);
    currentCoords = null;
    showSceneMessage('Añade frases para comenzar');
    return;
  }

  const embeddings = phrases.map(p => p.embedding);
  const reducer = reductionMethod === 'pca' ? pcaTo3D : reduceTo3D;
  const { coords, valid, reason } = reducer(embeddings);
  currentCoords = valid ? coords : null;

  if (!valid) {
    showSceneMessage(reason);
  } else {
    hideSceneMessage();
  }

  updateSpheres(phrases, currentCoords, newIndex);
  updateLines(phrases, currentCoords);
  await refreshQuerySphere();
}

// ─── Búsqueda semántica ──────────────────────────────────────────────────────

async function handleSearch(queryText) {
  if (!queryText || phrases.length === 0) return;

  const searchBtn = document.getElementById('search-btn');
  searchBtn.disabled = true;

  try {
    const queryVec = await embed(queryText);
    lastQuery = queryText;
    lastQueryVec = queryVec;
    const results = phrases
      .map((p, i) => ({ text: p.text, score: cosineSimilarity(queryVec, p.embedding), index: i }))
      .filter(r => phrases[r.index].enabled !== false)
      .sort((a, b) => b.score - a.score);
    renderResults(results);
    showQuerySphere(currentCoords, results, phrases.length);
  } catch (err) {
    console.error('Error en la búsqueda:', err);
    showToast('Error al procesar la búsqueda.');
  } finally {
    searchBtn.disabled = false;
  }
}

export function onSphereSelected(index) {
  const phrase = phrases[index];
  if (!phrase) return;

  const searchInput = document.getElementById('search-input');
  const searchBtn = document.getElementById('search-btn');
  searchInput.value = phrase.text;
  searchBtn.disabled = false;

  const rightPanel = document.getElementById('right-panel');
  if (rightPanel.classList.contains('collapsed')) {
    rightPanel.classList.remove('collapsed');
  }

  handleSearch(phrase.text);
}

// ─── Renderizado de listas ───────────────────────────────────────────────────

/**
 * Re-renderiza la lista de frases.
 * @param {number} animateFrom — índice desde el que animar (−1 = todos, ≥0 = solo ese)
 */
function renderPhraseList(animateFrom = -1) {
  const list = document.getElementById('phrase-list');
  list.innerHTML = '';
  const countEl = document.getElementById('phrase-count');
  if (countEl) countEl.textContent = phrases.length;

  phrases.forEach((phrase, i) => {
    const enabled = phrase.enabled !== false;
    const item = document.createElement('div');
    item.className = 'phrase-item' + (enabled ? '' : ' disabled');
    item.innerHTML = `
      <span class="phrase-dot" style="background:${phrase.color};box-shadow:0 0 6px ${phrase.color}88"></span>
      <span class="phrase-text">${escapeHtml(phrase.text)}</span>
      <button class="toggle-btn" title="${enabled ? 'Ocultar' : 'Mostrar'}">${enabled ? '●' : '○'}</button>
      <button class="delete-btn" title="Eliminar" data-index="${i}">×</button>
    `;
    item.querySelector('.toggle-btn').addEventListener('click', e => { e.stopPropagation(); togglePhrase(i); });
    item.querySelector('.delete-btn').addEventListener('click', e => { e.stopPropagation(); deletePhrase(i); });
    item.addEventListener('click', () => {
      focusSphere(i);
      onSphereSelected(i);
    });
    list.appendChild(item);

    // Solo animar el item nuevo (o todos si animateFrom === -1)
    if (animateFrom === -1 || i === animateFrom) {
      gsap.from(item, { opacity: 0, x: -16, duration: 0.25, delay: animateFrom === -1 ? i * 0.015 : 0 });
    }
  });

  updateToggleAllBtn();
}

function renderResults(results) {
  const list = document.getElementById('results-list');
  list.innerHTML = '';

  results.forEach((r, i) => {
    const pct = Math.max(0, Math.round(r.score * 100));
    const color = phrases[r.index]?.color ?? '#888';
    const item = document.createElement('div');
    item.className = 'result-item';
    item.innerHTML = `
      <div class="result-header">
        <span class="result-rank">${i + 1}.</span>
        <span class="result-text">${escapeHtml(r.text)}</span>
        <span class="result-score">${pct}%</span>
      </div>
      <div class="result-bar-bg">
        <div class="result-bar" style="background:${color}"></div>
      </div>
    `;
    list.appendChild(item);

    // Animar la barra de score
    gsap.to(item.querySelector('.result-bar'), {
      width: pct + '%',
      duration: 0.65,
      delay: i * 0.07,
      ease: 'power2.out',
    });

    gsap.from(item, { opacity: 0, y: 8, duration: 0.25, delay: i * 0.04 });
  });
}

// ─── Utilidades de UI ────────────────────────────────────────────────────────

/**
 * Actualiza la barra de progreso de descarga del modelo.
 * @param {number} progress — valor entre 0 y 100
 */
export function updateLoadingProgress(progress) {
  gsap.to('#progress-bar', { width: progress + '%', duration: 0.3, ease: 'none' });
  const label = document.getElementById('progress-label');
  if (label) {
    label.textContent = progress < 100
      ? `Descargando modelo... ${Math.round(progress)}%`
      : 'Inicializando...';
  }
}

/** Oculta el overlay de carga con fade out */
export function hideLoadingOverlay() {
  const overlay = document.getElementById('loading-overlay');
  gsap.to(overlay, {
    opacity: 0,
    duration: 0.6,
    ease: 'power2.out',
    onComplete: () => { overlay.style.display = 'none'; },
  });
}

/** Deshabilita/habilita los controles mientras se procesa */
export function setGlobalLoading(active) {
  const addInput = document.getElementById('add-input');
  const addBtn = document.getElementById('add-btn');
  const searchInput = document.getElementById('search-input');
  const searchBtn = document.getElementById('search-btn');
  addInput.disabled = active;
  addBtn.disabled = active;
  searchInput.disabled = active;
  searchBtn.disabled = active || searchInput.value.trim().length === 0;
}

function showSceneMessage(msg) {
  const el = document.getElementById('scene-message');
  if (el) { el.textContent = msg; el.style.display = 'block'; }
}

function hideSceneMessage() {
  const el = document.getElementById('scene-message');
  if (el) el.style.display = 'none';
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.style.display = 'block';
  gsap.fromTo(toast, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3 });
  setTimeout(() => {
    gsap.to(toast, {
      opacity: 0,
      y: 10,
      duration: 0.3,
      onComplete: () => { toast.style.display = 'none'; },
    });
  }, 3500);
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
