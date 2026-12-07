// Debug check (t37): how many texture samplers the compiled programs use. Fog of war adds one sampler
// (uFogTex) to the island materials, and a GPU gives a fragment shader MAX_TEXTURE_IMAGE_UNITS
// (16 on the common minimum). Counts every sampler uniform of a program (the vertex stage's too, so
// an upper bound). Returns {max, limit, worst: program name}.
export function samplerCounts(renderer) {
  const gl = renderer.getContext();
  const sampler = new Set([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY].filter((v) => v !== undefined));
  let max = 0, worst = '';
  for (const p of renderer.info.programs ?? []) {
    let n = 0;
    for (let i = 0, c = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i < c; i++) if (sampler.has(gl.getActiveUniform(p.program, i).type)) n++;
    if (n > max) { max = n; worst = p.name; }
  }
  return { max, limit: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), worst };
}
