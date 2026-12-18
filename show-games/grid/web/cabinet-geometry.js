function unitVector(from, to) {
  const x = to[0] - from[0];
  const y = to[1] - from[1];
  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length, length };
}

function roundedPolygon(points, requestedRadius) {
  const corners = points.map((point, index) => {
    const incoming = unitVector(point, points.at(index - 1));
    const outgoing = unitVector(point, points[(index + 1) % points.length]);
    const cosine = incoming.x * outgoing.x + incoming.y * outgoing.y;
    return { point, incoming, outgoing, factor: Math.sqrt(Math.max(0, (1 + cosine) / (1 - cosine))) };
  });
  // A tangent uses radius × cot(angle / 2) of each adjoining edge.
  const radius = Math.max(0, Math.min(requestedRadius, ...corners.map((corner, index) =>
    corner.outgoing.length / (corner.factor + corners[(index + 1) % corners.length].factor),
  )));
  const position = ([x, y], direction, distance) =>
    `${(x + direction.x * distance).toFixed(4)} ${(y + direction.y * distance).toFixed(4)}`;
  const arcs = corners.map(({ point, incoming, outgoing, factor }) => {
    const distance = radius * factor;
    return { entry: position(point, incoming, distance), exit: position(point, outgoing, distance) };
  });
  const segment = ({ entry, exit }) => radius > 0 ? `L ${entry} A ${radius} ${radius} 0 0 1 ${exit}` : `L ${entry}`;
  return `M ${arcs.at(-1).exit} ${arcs.map(segment).join(' ')} Z`;
}

export function cabinetOutlines(cabinet, screen, tile, gap, lensInset) {
  const slope = (tile.width + gap) / (3 * (cabinet.height - tile.top));
  const normal = Math.hypot(1, slope);
  // A normal offset d shifts x by d × √(1 + slope²) at the same height.
  const leftEdge = (y, offset) => slope * (y - tile.top) + offset * normal;

  function frame(box, radius) {
    const shoulder = tile.top + box.left * (1 - normal) / slope - box.top;
    const foot = leftEdge(box.top + box.height, box.left) - box.left;
    return roundedPolygon([
      [0, 0], [box.width, 0], [box.width, shoulder],
      [box.width - foot, box.height], [foot, box.height], [0, shoulder],
    ], radius);
  }

  function button(inset, origin) {
    const top = inset - origin;
    const bottom = tile.height - inset - origin;
    const width = tile.width - 2 * origin;
    const topLeft = leftEdge(tile.top + inset, tile.left + inset) - tile.left - origin;
    const bottomLeft = leftEdge(tile.top + tile.height - inset, tile.left + inset) - tile.left - origin;
    return roundedPolygon([[topLeft, top], [width - topLeft, top],
      [width - bottomLeft, bottom], [bottomLeft, bottom]], tile.radius - inset);
  }

  const lensEdge = tile.border + lensInset;
  return {
    cabinet: frame(cabinet, cabinet.radius),
    screen: frame(screen, cabinet.radius - screen.left),
    tile: button(0, 0),
    face: button(tile.border, tile.border),
    lens: button(lensEdge, tile.border),
    lensInside: button(lensEdge + 1, tile.border),
    captionInset: leftEdge(tile.top + tile.height - tile.border, tile.left + tile.border) - tile.left - tile.border,
  };
}
