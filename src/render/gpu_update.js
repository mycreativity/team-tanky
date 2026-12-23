// Changing a texture or an index buffer that the graphics chip still draws with, without waiting for the chip (#418).
//
// WebKit, so every browser and app on an iPhone, runs WebGL in a process of its own, on Metal. That process stops until the
// chip has finished every frame under way when
// - new texels for a texture of those frames come from the page's memory (texSubImage2D with an array), however few;
// - something is drawn with an index buffer that has changed and that those frames use too: it reads the indices back.
// The longer the chip takes for a picture, the longer that lasts: up to 12 ms a frame with a heavy one, in every frame with
// a unit selected. The page does not see it: its own calls return at once. Seen in the source of WebKit 7625 (iOS 27.2) and
// measured with it on a Mac; the versions after it no longer wait for the first of the two. Chrome waits for neither.
//
// So nothing is changed while a frame under way may use it:
// - what changes as a whole and is small stands ready a few times, and each change goes to the one that has rested longest
//   (inTurn), in every browser: textures over the same array (the fog, the soot), index buffers (the marks on the ground,
//   the decals in sight);
// - a small part of a large texture (the tracks) goes through a buffer, from which the chip copies it in its turn
//   (createTexelPatch). In WebKit alone: elsewhere there is no wait to win, and not every phone has been measured.
// Vertex buffers need none of this: no draw was seen to wait for a changed one.
// How long the graphics process is busy after each frame: node tools/first_times.mjs --webkit.

import * as THREE from 'three';

/** One more than the frames a browser lets the chip be behind (three, in WebKit). */
export const TURNS = 4;

export const WEBKIT = /Apple/.test(globalThis.navigator?.vendor ?? '');

/**
 * A texture or an index buffer that changes as a whole, TURNS times over the same data. `make()` makes one; its upload
 * callback (a texture's onUpdate, an attribute's onUploadCallback) is taken. The others go to the graphics card at their first turn.
 */
export function inTurn(make) {
  let k = 0, up = false; // up: the one in use has gone to the graphics card since its last change
  const done = () => { up = true; };
  const all = Array.from({ length: TURNS }, () => {
    const one = make();
    if (one.isTexture) one.onUpdate = done; else one.onUpload(done);
    return one;
  });
  return {
    all,
    /** The one to draw with. */
    get now() { return all[k]; },
    /** The data has changed: returns the one to draw with from now on. Several changes before the next frame go up together. */
    changed() {
      if (up) { k = (k + 1) % TURNS; up = false; }
      all[k].needsUpdate = true;
      return all[k];
    },
  };
}

/**
 * Small parts of a large RGBA8 texture, `side` x `side` texels at most: fill `bytes` from its start, w x h texels row by
 * row, then put them at (x, y). Call it outside a drawing: in the middle of one the chip would have to set its picture aside for the copy.
 */
export function createTexelPatch(renderer, side, { webkit = WEBKIT } = {}) {
  const bytes = new Uint8Array(side * side * 4);
  const staging = new THREE.DataTexture(bytes, side, side, THREE.RGBAFormat, THREE.UnsignedByteType); // never goes up itself: copyTextureToTexture reads its bytes
  const at = new THREE.Vector2();
  const gl = webkit ? renderer.getContext() : null;
  let buffer = null;
  return {
    bytes,
    put(texture, x, y, w, h) {
      staging.image.width = w;
      staging.image.height = h;
      at.set(x, y);
      if (!gl) { renderer.copyTextureToTexture(at, staging, texture); return; }
      renderer.initTexture(texture); // when the texture itself still has to go up, that is from memory: before a buffer is bound
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer ??= gl.createBuffer());
      gl.bufferData(gl.PIXEL_UNPACK_BUFFER, bytes, gl.STREAM_DRAW, 0, w * h * 4);
      staging.image.data = 0; // three.js hands it to texSubImage2D, which takes a number as the place in the buffer
      renderer.copyTextureToTexture(at, staging, texture);
      staging.image.data = bytes;
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); // three.js does not know of it
    },
    /** After a lost WebGL context, which took the buffer along. */
    reset() { buffer = null; },
  };
}
