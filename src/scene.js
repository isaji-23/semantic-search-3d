/**
 * scene.js — escena 3D con Three.js
 *
 * Gestiona toda la visualización WebGL:
 *   - Esferas de colores posicionadas según coordenadas UMAP
 *   - Líneas entre esferas con alta similitud semántica
 *   - Esfera blanca pulsante para la query de búsqueda
 *   - Grid de referencia con toggle
 *   - Interacción: hover (tooltip + escala), clic (selección)
 *   - Animaciones de entrada y de cámara con GSAP
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { gsap } from 'gsap';
import { cosineSimilarity } from './search.js';

// ─── Constantes ────────────────────────────────────────────────────────────
const SPHERE_RADIUS = 0.08;
const UMAP_SCALE = 3.5;          // escala para separar las esferas en la escena
const SIMILARITY_THRESHOLD = 0.7; // umbral para dibujar líneas de similitud
const HOVER_SCALE = 1.35;

// ─── Estado del módulo ──────────────────────────────────────────────────────
let renderer, camera, scene, controls;
let sphereMeshes = [];   // THREE.Mesh[] — una por frase
let lineSegments = null; // THREE.LineSegments — líneas de similitud
let querySphere = null;  // THREE.Mesh — esfera blanca de la query
let queryLines = null;   // THREE.LineSegments — líneas desde la query
let gridXZ = null;       // THREE.GridHelper — plano horizontal (XZ)
let gridXY = null;       // THREE.GridHelper — plano vertical frontal (XY)
let gridYZ = null;       // THREE.GridHelper — plano vertical lateral (YZ)
let tooltip = null;      // elemento DOM del tooltip
let raycaster = new THREE.Raycaster();
let mouse = new THREE.Vector2();
let hoveredIndex = -1;
let onClickCallback = null; // function(index: number)

// ─── Inicialización ─────────────────────────────────────────────────────────

/**
 * Inicializa la escena en el canvas dado.
 * @param {HTMLCanvasElement} canvas
 * @param {function(number): void} onSphereClick — callback al hacer clic en una esfera
 */
export function initScene(canvas, onSphereClick) {
  onClickCallback = onSphereClick;

  // Renderer WebGL — antialias para bordes suaves
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setClearColor(0x0a0a0f);

  // Cámara perspectiva
  camera = new THREE.PerspectiveCamera(60, 1, 0.01, 500);
  camera.position.set(0, 0, 8);

  // Escena
  scene = new THREE.Scene();

  // Iluminación: ambiente suave + punto de luz para dar volumen a las esferas
  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  const pointLight = new THREE.PointLight(0xffffff, 2, 100);
  pointLight.position.set(5, 5, 8);
  scene.add(pointLight);
  const fillLight = new THREE.PointLight(0x4488ff, 0.8, 100);
  fillLight.position.set(-5, -3, -5);
  scene.add(fillLight);

  // OrbitControls — rotar, zoom y pan con el ratón
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 1;
  controls.maxDistance = 30;

  // Al empezar a arrastrar, cancelar animaciones de vuelo de cámara y esferas
  controls.addEventListener('start', () => {
    gsap.killTweensOf(camera.position);
    sphereMeshes.forEach(m => gsap.killTweensOf(m.position));
  });

  // Tres planos de referencia — XZ visible por defecto, XY e YZ ocultos
  function makeGrid() {
    const g = new THREE.GridHelper(8, 8, 0x1a1a3a, 0x111128);
    g.material.opacity = 0.5;
    g.material.transparent = true;
    return g;
  }
  gridXZ = makeGrid();
  scene.add(gridXZ);

  gridXY = makeGrid();
  gridXY.rotation.x = Math.PI / 2; // gira XZ → XY
  gridXY.visible = false;
  scene.add(gridXY);

  gridYZ = makeGrid();
  gridYZ.rotation.z = Math.PI / 2; // gira XZ → YZ
  gridYZ.visible = false;
  scene.add(gridYZ);

  // Tooltip DOM
  tooltip = document.getElementById('tooltip');

  // Eventos del canvas
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('click', onMouseClick);

  // Redimensionar cuando cambia el tamaño del canvas
  const ro = new ResizeObserver(resizeRenderer);
  ro.observe(canvas);
  resizeRenderer();

  // Loop de renderizado
  animate();
}

export function toggleGridXZ() { if (gridXZ) gridXZ.visible = !gridXZ.visible; return gridXZ?.visible ?? false; }
export function toggleGridXY() { if (gridXY) gridXY.visible = !gridXY.visible; return gridXY?.visible ?? false; }
export function toggleGridYZ() { if (gridYZ) gridYZ.visible = !gridYZ.visible; return gridYZ?.visible ?? false; }

/** Muestra u oculta la esfera de índice dado */
export function setSphereVisible(index, visible) {
  if (sphereMeshes[index]) sphereMeshes[index].visible = visible;
}

/** Pulsa la esfera y mueve la cámara hacia ella (clic desde la lista de frases) */
export function focusSphere(index) {
  const mesh = sphereMeshes[index];
  if (!mesh || !mesh.visible) return;
  gsap.killTweensOf(mesh.scale);
  gsap.to(mesh.scale, {
    x: 2.2, y: 2.2, z: 2.2,
    duration: 0.18,
    ease: 'power2.out',
    onComplete: () => gsap.to(mesh.scale, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'elastic.out(1, 0.4)' }),
  });
  animateCameraToward(mesh.position.clone());
}

function resizeRenderer() {
  const canvas = renderer.domElement;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (w === 0 || h === 0) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

// ─── Gestión de esferas ─────────────────────────────────────────────────────

function createSphereMesh(phrase, index) {
  const geometry = new THREE.SphereGeometry(SPHERE_RADIUS, 32, 16);
  const material = new THREE.MeshPhongMaterial({
    color: new THREE.Color(phrase.color),
    emissive: new THREE.Color(phrase.color).multiplyScalar(0.2),
    shininess: 90,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData = { index, text: phrase.text };
  return mesh;
}

/**
 * Actualiza las esferas en la escena.
 *
 * @param {Array<{text, color, embedding, enabled}>} phrases
 * @param {number[][]|null} coords — coordenadas UMAP 3D (null si < 4 frases)
 * @param {number} newIndex — si >= 0, modo incremental: solo anima la esfera nueva
 *                            con spring, y mueve las existentes con tween suave.
 *                            Si -1 (defecto), reconstruye todo desde cero.
 */
export function updateSpheres(phrases, coords, newIndex = -1) {
  if (newIndex === -1) {
    // Reconstrucción completa — limpiar y recrear todas las esferas
    sphereMeshes.forEach(m => scene.remove(m));
    sphereMeshes = [];
    hoveredIndex = -1;

    if (phrases.length === 0) return;

    phrases.forEach((phrase, i) => {
      const mesh = createSphereMesh(phrase, i);
      mesh.position.set(0, 0, 0);
      mesh.visible = phrase.enabled !== false;
      scene.add(mesh);
      sphereMeshes.push(mesh);

      const target = getTargetPosition(i, phrases.length, coords);
      gsap.to(mesh.position, {
        x: target.x, y: target.y, z: target.z,
        duration: 1.4,
        delay: i * 0.04,
        ease: 'elastic.out(1, 0.55)',
      });
    });
  } else {
    // Modo incremental — mover esferas existentes suavemente, añadir la nueva con spring
    for (let i = 0; i < sphereMeshes.length; i++) {
      const target = getTargetPosition(i, phrases.length, coords);
      gsap.to(sphereMeshes[i].position, {
        x: target.x, y: target.y, z: target.z,
        duration: 0.8,
        ease: 'power2.inOut',
      });
    }

    const phrase = phrases[newIndex];
    const mesh = createSphereMesh(phrase, newIndex);
    mesh.position.set(0, 0, 0);
    mesh.visible = phrase.enabled !== false;
    scene.add(mesh);
    sphereMeshes.push(mesh);

    const target = getTargetPosition(newIndex, phrases.length, coords);
    gsap.to(mesh.position, {
      x: target.x, y: target.y, z: target.z,
      duration: 1.4,
      ease: 'elastic.out(1, 0.55)',
    });
  }
}

/**
 * Actualiza las líneas de similitud entre esferas.
 * Solo dibuja líneas para pares con similitud coseno > SIMILARITY_THRESHOLD.
 *
 * @param {Array<{embedding: Float32Array}>} phrases
 * @param {number[][]|null} coords
 */
export function updateLines(phrases, coords) {
  if (lineSegments) {
    scene.remove(lineSegments);
    lineSegments = null;
  }

  if (!coords || phrases.length < 2) return;

  const positions = [];
  const colors = [];

  for (let i = 0; i < phrases.length; i++) {
    for (let j = i + 1; j < phrases.length; j++) {
      if (phrases[i].enabled === false || phrases[j].enabled === false) continue;
      const sim = cosineSimilarity(phrases[i].embedding, phrases[j].embedding);
      if (sim < SIMILARITY_THRESHOLD) continue;

      const a = getTargetPosition(i, phrases.length, coords);
      const b = getTargetPosition(j, phrases.length, coords);

      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);

      // Opacidad proporcional a la similitud (mapeada al rango del umbral→1)
      const alpha = (sim - SIMILARITY_THRESHOLD) / (1 - SIMILARITY_THRESHOLD);
      colors.push(alpha, alpha, alpha, alpha, alpha, alpha);
    }
  }

  if (positions.length === 0) return;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  lineSegments = new THREE.LineSegments(geometry, material);
  scene.add(lineSegments);
}

// ─── Esfera de query ────────────────────────────────────────────────────────

/**
 * Muestra la esfera blanca pulsante de la query y líneas a los top resultados.
 *
 * @param {number[][]|null} coords — coordenadas UMAP actuales
 * @param {Array<{index: number, score: number}>} topResults — resultados rankeados
 * @param {number} phraseCount — número de frases en el corpus
 */
export function showQuerySphere(coords, topResults, phraseCount) {
  removeQuerySphere();

  if (topResults.length === 0) return;

  // Posición de la esfera query: centroide de los top 3 resultados + offset
  let qPos = new THREE.Vector3();
  const top = topResults.slice(0, 3);

  if (coords) {
    top.forEach(r => {
      const p = getTargetPosition(r.index, phraseCount, coords);
      qPos.add(p);
    });
    qPos.divideScalar(top.length);
    // Offset para que no se superponga exactamente con las esferas
    qPos.add(new THREE.Vector3(0.25, 0.4, 0.3));
  } else {
    qPos.set(0, 1.5, 0);
  }

  // Esfera blanca brillante
  const geometry = new THREE.SphereGeometry(SPHERE_RADIUS * 1.6, 32, 16);
  const material = new THREE.MeshPhongMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.7,
    transparent: true,
    opacity: 0.95,
  });
  querySphere = new THREE.Mesh(geometry, material);
  querySphere.position.copy(qPos);
  scene.add(querySphere);

  // Animación pulsante (yoyo infinito)
  gsap.to(querySphere.scale, {
    x: 1.5, y: 1.5, z: 1.5,
    duration: 0.9,
    ease: 'sine.inOut',
    yoyo: true,
    repeat: -1,
  });

  // Líneas blancas desde la query a los top 5 resultados
  if (coords) {
    const linePositions = [];
    topResults.slice(0, 5).forEach(r => {
      const rPos = getTargetPosition(r.index, phraseCount, coords);
      linePositions.push(
        qPos.x, qPos.y, qPos.z,
        rPos.x, rPos.y, rPos.z
      );
    });

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    queryLines = new THREE.LineSegments(lineGeo, lineMat);
    scene.add(queryLines);

    // Animar la cámara hacia la zona de los resultados
    animateCameraToward(qPos);
  }
}

/**
 * Elimina una esfera de la escena con animación de contracción.
 * Las esferas restantes se desplazan suavemente a sus nuevas posiciones UMAP.
 *
 * @param {number} deletedIndex — índice en sphereMeshes de la esfera a eliminar
 * @param {Array} phrases — lista ya actualizada (sin la frase eliminada)
 * @param {number[][]|null} coords — nuevas coordenadas UMAP
 */
export function deleteSphere(deletedIndex, phrases, coords) {
  const mesh = sphereMeshes[deletedIndex];
  if (!mesh) return;

  // Animar contracción y luego retirar de la escena
  gsap.to(mesh.scale, {
    x: 0, y: 0, z: 0,
    duration: 0.3,
    ease: 'back.in(2)',
    onComplete: () => scene.remove(mesh),
  });

  // Quitar del array de tracking y corregir índices de los restantes
  sphereMeshes.splice(deletedIndex, 1);
  hoveredIndex = -1;
  for (let i = deletedIndex; i < sphereMeshes.length; i++) {
    sphereMeshes[i].userData.index = i;
  }

  // Mover esferas restantes a las nuevas posiciones UMAP
  for (let i = 0; i < sphereMeshes.length; i++) {
    const target = getTargetPosition(i, phrases.length, coords);
    gsap.to(sphereMeshes[i].position, {
      x: target.x, y: target.y, z: target.z,
      duration: 0.8,
      ease: 'power2.inOut',
    });
  }
}

export function removeQuerySphere() {
  if (querySphere) {
    gsap.killTweensOf(querySphere.scale);
    scene.remove(querySphere);
    querySphere = null;
  }
  if (queryLines) {
    scene.remove(queryLines);
    queryLines = null;
  }
}

// ─── Eventos: hover y clic ──────────────────────────────────────────────────

function onMouseMove(event) {
  updateMouseCoords(event);
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObjects(sphereMeshes.filter(m => m.visible));

  if (hits.length > 0) {
    const mesh = hits[0].object;
    const idx = mesh.userData.index;

    if (idx !== hoveredIndex) {
      // Restaurar escala de la esfera anterior
      if (hoveredIndex >= 0 && sphereMeshes[hoveredIndex]) {
        gsap.to(sphereMeshes[hoveredIndex].scale, {
          x: 1, y: 1, z: 1,
          duration: 0.2,
          ease: 'power2.out',
        });
      }
      // Ampliar la nueva esfera
      gsap.to(mesh.scale, {
        x: HOVER_SCALE, y: HOVER_SCALE, z: HOVER_SCALE,
        duration: 0.2,
        ease: 'power2.out',
      });
      hoveredIndex = idx;
    }

    // Mostrar tooltip junto al cursor
    if (tooltip) {
      tooltip.textContent = mesh.userData.text;
      tooltip.style.left = (event.clientX + 14) + 'px';
      tooltip.style.top = (event.clientY - 10) + 'px';
      tooltip.style.display = 'block';
    }

    renderer.domElement.style.cursor = 'pointer';
  } else {
    // Sin hover: restaurar esfera y ocultar tooltip
    if (hoveredIndex >= 0 && sphereMeshes[hoveredIndex]) {
      gsap.to(sphereMeshes[hoveredIndex].scale, {
        x: 1, y: 1, z: 1,
        duration: 0.2,
        ease: 'power2.out',
      });
      hoveredIndex = -1;
    }
    if (tooltip) tooltip.style.display = 'none';
    renderer.domElement.style.cursor = 'default';
  }
}

function onMouseClick(event) {
  updateMouseCoords(event);
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObjects(sphereMeshes.filter(m => m.visible));
  if (hits.length > 0 && onClickCallback) {
    onClickCallback(hits[0].object.userData.index);
  }
}

function updateMouseCoords(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
}

// ─── Utilidades ─────────────────────────────────────────────────────────────

/**
 * Convierte el índice de una frase a su posición THREE.Vector3 en la escena.
 * Si no hay coordenadas UMAP, usa un círculo de respaldo.
 */
function getTargetPosition(index, total, coords) {
  if (coords && coords[index]) {
    return new THREE.Vector3(
      coords[index][0] * UMAP_SCALE,
      coords[index][1] * UMAP_SCALE,
      coords[index][2] * UMAP_SCALE
    );
  }
  // Posición de respaldo: círculo en el plano XY
  const angle = (index / Math.max(total, 1)) * Math.PI * 2;
  return new THREE.Vector3(
    Math.cos(angle) * 1.5,
    Math.sin(angle) * 1.5,
    0
  );
}

/** Anima suavemente la cámara hacia una posición objetivo */
function animateCameraToward(target) {
  const dir = target.clone().normalize();
  const dist = camera.position.length();
  const newPos = dir.multiplyScalar(Math.max(dist, 6));

  gsap.to(camera.position, {
    x: newPos.x,
    y: newPos.y,
    z: newPos.z + 2,
    duration: 1.8,
    ease: 'power2.inOut',
    onUpdate: () => controls.update(),
  });
}
