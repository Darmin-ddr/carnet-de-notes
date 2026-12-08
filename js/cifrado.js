/* Cifrado de los datos con contraseña, con la Web Crypto API del navegador.
 *
 *   clave  = PBKDF2-SHA256(contraseña, sal aleatoria de 16 bytes, 600 000 iteraciones)
 *   cifrado = AES-GCM de 256 bits, con un vector de inicialización aleatorio en cada guardado
 *
 * El resultado es un «sobre» JSON con todo lo necesario para descifrarlo con la contraseña
 * (sal, iteraciones, IV y texto cifrado). AES-GCM es autenticado: una contraseña incorrecta
 * o unos datos alterados hacen fallar el descifrado.
 * La contraseña no se guarda en ningún sitio; la clave derivada solo vive en memoria y no
 * se puede exportar. Si se olvida la contraseña, los datos no se pueden recuperar. */
self.Cifrado = (function () {
  'use strict';
  const FORMATO = 'carnet-aesgcm-1';
  const ITER = 600000; // recomendación OWASP 2023 para PBKDF2-SHA256
  const te = new TextEncoder();
  const td = new TextDecoder();

  function b64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function derivar(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(String(pass).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // Clave nueva (sal nueva) para una contraseña
  async function nuevaClave(pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { key: await derivar(pass, salt, ITER), salt, iter: ITER };
  }

  async function cifrar(clave, texto) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, clave.key, te.encode(texto)));
    return { enc: FORMATO, kdf: 'PBKDF2-SHA256', iter: clave.iter, salt: b64(clave.salt), iv: b64(iv), ct: b64(ct) };
  }

  async function descifrar(clave, sobre) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sobre.iv) }, clave.key, unb64(sobre.ct));
    return td.decode(pt);
  }

  // Abre un sobre con la contraseña. Lanza un error si la contraseña no es correcta.
  async function abrir(sobre, pass) {
    const salt = unb64(sobre.salt);
    const clave = { key: await derivar(pass, salt, Number(sobre.iter) || ITER), salt, iter: Number(sobre.iter) || ITER };
    let texto;
    try { texto = await descifrar(clave, sobre); } catch (e) { throw new Error('Contraseña incorrecta'); }
    return { clave, texto };
  }

  const esSobre = (o) => !!(o && o.enc === FORMATO && typeof o.ct === 'string' && typeof o.salt === 'string');

  return {
    disponible: !!(self.crypto && crypto.subtle),
    nuevaClave, cifrar, descifrar, abrir, esSobre
  };
})();
