    rings.push(`M${pair(x + nx * r.rd, y + ny * r.rd)}Q${pair(x + Math.cos(a) * bow, y + Math.sin(a) * bow)} ${pair(x - nx * r.rv, y - ny * r.rv)}`);
  }
  const e = hs.point(hs.eyeH, hs.phiE);
  return { body: path(body), rings, leaves: leaves.map(path), fin: path(fin), eye: { x: X(e.x), y: Y(e.y), r: Math.max(0.8, hs.er * kx) } };
}
