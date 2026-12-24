// Utilidades pequeñas que comparten los módulos: números, textos, azar fijo y ruido.
export const PI = Math.PI;
export const GRADOS = PI / 180;
export const entre = (v, a, b) => Math.max(a, Math.min(b, v));
export const mezcla = (a, b, t) => a + (b - a) * t;
export const escalon = (a, b, v) => { const t = entre((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const reloj = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
export const poner = (texto, datos) => texto.replace(/\{(\w+)\}/g, (_, k) => datos[k]);
export const tinta = (hex) => parseInt(hex.slice(1), 16);                    // "#rrggbb" -> número
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Dos números fijos de -1 a 1 para cada cosa (desorden de un soldado, dónde cae un tiro)
export function azar(a, b) {
  let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return [((h & 0xffff) / 0x7fff) - 1, ((h >>> 16) / 0x7fff) - 1];
}

// Azar con semilla (mulberry32): el terreno y las figuras salen siempre igual
export function sorteo(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ruido suave de 0 a 1 que se repite cada `lado` unidades: una tabla de azar leída con mezcla
export function ruido(semilla, lado) {
  const dado = sorteo(semilla), tabla = new Float32Array(lado * lado), tope = lado - 1;
  for (let i = 0; i < tabla.length; i++) tabla[i] = dado();
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const i0 = x0 & tope, i1 = (x0 + 1) & tope, j0 = (y0 & tope) * lado, j1 = ((y0 + 1) & tope) * lado;
    const a = tabla[j0 + i0], b = tabla[j0 + i1], c = tabla[j1 + i0], d = tabla[j1 + i1];
    return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
  };
}

// El mismo ruido con la rejilla girada: al cortarlo por un umbral, las manchas no salen alineadas
// con las celdas del mapa
const GIRO = [Math.cos(0.6), Math.sin(0.6)];
export function ruidoGirado(semilla, lado) {
  const n = ruido(semilla, lado), [c, s] = GIRO;
  return (x, y) => n(x * c - y * s, x * s + y * c);
}

// El ángulo `a` acercado a `b` como mucho `paso` (por el lado corto)
export function girar(a, b, paso) {
  let d = (b - a) % (2 * PI);
  if (d > PI) d -= 2 * PI; else if (d < -PI) d += 2 * PI;
  return Math.abs(d) <= paso ? b : a + Math.sign(d) * paso;
}
